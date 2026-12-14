#!/usr/bin/env bash
# Compiles SwiftFormat (nicklockwood/SwiftFormat) to the wasm artifact shipped
# by @scalar/swift-fmt.
#
# Requires nothing preinstalled: the Swift toolchain, the Swift SDK for
# WebAssembly and Binaryen are downloaded into ./toolchain, which is gitignored.
# Consumers of the package need nothing but Node. Expect ~20 minutes on a cold
# run, most of it the toolchain download.
#
# The artifact is committed, so this only needs rerunning when the pins below
# change. Commit the result: the bytes in git are the bytes the tests run
# against.
#
# Linux x86_64/aarch64 only. The Swift SDK for WebAssembly is cross-platform,
# but the *host* toolchain URL below is a Linux tarball; on macOS install a
# matching Swift 6.4.2 toolchain and set SWIFT_BIN to its bin directory.
set -euo pipefail
cd "$(dirname "$0")"

# SwiftFormat 0.64.7 is the release nishfmt matches, so the two stay on one
# reference. SwiftFormat has no dependencies and does not track Swift's
# releases; the toolchain and the Swift SDK have to agree with each other -
# from Swift 6.1 the SDK's version must match the toolchain's exactly.
SWIFT_VERSION="${SWIFT_VERSION:-6.4.2}"
SWIFTFORMAT_VERSION="${SWIFTFORMAT_VERSION:-0.64.7}"
BINARYEN_VERSION="${BINARYEN_VERSION:-133}"

TOOLCHAIN="$PWD/toolchain"
OUT="../../packages/swift/swift_fmt.wasm.br"
mkdir -p "$TOOLCHAIN"

if [ "$(uname -s)" != "Linux" ] && [ -z "${SWIFT_BIN:-}" ]; then
  echo "this script downloads a Linux toolchain; on $(uname -s) install Swift $SWIFT_VERSION and set SWIFT_BIN" >&2
  exit 1
fi

case "$(uname -m)" in
  x86_64 | amd64) swift_arch=""; binaryen_arch="x86_64" ;;
  arm64 | aarch64) swift_arch="-aarch64"; binaryen_arch="aarch64" ;;
  *) echo "unsupported arch: $(uname -m)" >&2; exit 1 ;;
esac

SWIFT_HOME="$TOOLCHAIN/swift-$SWIFT_VERSION"
if [ -z "${SWIFT_BIN:-}" ] && [ ! -x "$SWIFT_HOME/usr/bin/swift" ]; then
  echo "fetching Swift $SWIFT_VERSION"
  url="https://download.swift.org/swift-${SWIFT_VERSION}-release/ubuntu2404${swift_arch}/swift-${SWIFT_VERSION}-RELEASE/swift-${SWIFT_VERSION}-RELEASE-ubuntu24.04${swift_arch}.tar.gz"
  rm -rf "$SWIFT_HOME"
  mkdir -p "$SWIFT_HOME"
  curl -fsSL "$url" | tar xz -C "$SWIFT_HOME" --strip-components=1
fi
SWIFT_BIN="${SWIFT_BIN:-$SWIFT_HOME/usr/bin}"
export PATH="$SWIFT_BIN:$PATH"

# The Swift SDK for WebAssembly is an official swift.org artifact - this is not
# the SwiftWasm fork. `swift sdk install` is idempotent-ish but errors if the
# bundle is already there, so only install when it is missing.
SDK_ID="swift-${SWIFT_VERSION}-RELEASE_wasm"
if ! swift sdk list 2>/dev/null | grep -qx "$SDK_ID"; then
  echo "fetching the Swift SDK for WebAssembly $SWIFT_VERSION"
  sdk_url="https://download.swift.org/swift-${SWIFT_VERSION}-release/wasm-sdk/swift-${SWIFT_VERSION}-RELEASE/swift-${SWIFT_VERSION}-RELEASE_wasm.artifactbundle.tar.gz"
  curl -fsSL -o "$TOOLCHAIN/wasm-sdk.artifactbundle.tar.gz" "$sdk_url"
  swift sdk install "$TOOLCHAIN/wasm-sdk.artifactbundle.tar.gz"
fi

BINARYEN_HOME="$TOOLCHAIN/binaryen-version_$BINARYEN_VERSION"
if [ ! -x "$BINARYEN_HOME/bin/wasm-opt" ]; then
  echo "fetching Binaryen $BINARYEN_VERSION"
  url="https://github.com/WebAssembly/binaryen/releases/download/version_${BINARYEN_VERSION}/binaryen-version_${BINARYEN_VERSION}-${binaryen_arch}-linux.tar.gz"
  curl -fsSL "$url" | tar xz -C "$TOOLCHAIN"
fi

# SwiftFormat is cloned rather than vendored, at the release tag, and
# Package.swift next to this file points at the clone.
if [ ! -d "SwiftFormat/.git" ]; then
  echo "fetching SwiftFormat $SWIFTFORMAT_VERSION"
  rm -rf SwiftFormat
  git clone --depth 1 --branch "$SWIFTFORMAT_VERSION" \
    https://github.com/nicklockwood/SwiftFormat.git SwiftFormat
else
  git -C SwiftFormat fetch --depth 1 origin "tag" "$SWIFTFORMAT_VERSION"
  git -C SwiftFormat checkout -q -f "$SWIFTFORMAT_VERSION"
fi

# Start from a clean tree so a rerun does not stack the patch on patched source.
# The patch gates the code that runs on Dispatch queues - file enumeration,
# configuration discovery, the CLI's stdin and file paths, and the per-rule
# timeout - behind `canImport(Dispatch)`, which the WASI SDK does not provide,
# and adds formatSourceLikeStdin, the CLI's stdin path as one function that
# Sources/swift_fmt/format.swift calls. On WASI the rules run in place rather
# than on a queue, in the same order; there is no second thread to time one
# out from, so --timeout has no effect.
git -C SwiftFormat checkout -q -- .
git -C SwiftFormat apply "$PWD/swiftformat-wasi.patch"

# The SDK *id*, not the triple. Both installed SDKs - the normal one and the
# embedded one - declare wasm32-unknown-wasip1, so `--swift-sdk
# wasm32-unknown-wasip1` is ambiguous and resolves to the embedded SDK, which
# has no Foundation and cannot build SwiftFormat.
#
# stack-size is not a tuning knob either. The default wasm stack is 64KB, and
# SwiftFormat's rules recurse into nested scopes and expressions, so deeply
# nested source traps with "memory access out of bounds" long before the
# native tool would. With 16MB, parentheses nested 5,000 deep still format as
# they do natively; at 10,000 the wasm traps and the native binary does not.
#
# -mexec-model=reactor has to reach clang, not wasm-ld - passing it with
# -Xlinker gets "invalid target architecture: exec-model=reactor". It makes the
# module export `_initialize` rather than `_start`, so the host instantiates
# once and calls `run` per format instead of rebuilding the memory image.
#
# -O rather than -Osize, because almost all of a format's time is spent inside
# SwiftFormat rather than in the host, so this is the knob that moves it.
SWIFT_BUILD_FLAGS=(
  --swift-sdk "$SDK_ID"
  -c release
  -Xswiftc -O
  -Xswiftc -gnone
  -Xlinker -z -Xlinker stack-size=16777216
  -Xswiftc -Xclang-linker -Xswiftc -mexec-model=reactor
  -Xlinker --export=run
)
swift build "${SWIFT_BUILD_FLAGS[@]}"

# Asked for rather than spelled out: Swift 6.4 made swift-build the default
# build system, and it lays products out under .build/out/Products/ where the
# native one used .build/wasm32-unknown-wasip1/release/.
RAW="$(swift build "${SWIFT_BUILD_FLAGS[@]}" --show-bin-path)/swift_fmt.wasm"

# This pass is worth ~24MB on top of what -gnone already saves, mostly by
# stripping the debug sections SwiftPM emits regardless. -O3 rather than -Os
# because it is no larger once compressed and never slower; the level matters
# far less here than swiftc's does.
"$BINARYEN_HOME/bin/wasm-opt" -O3 --strip-debug --strip-producers "$RAW" -o swift_fmt.opt.wasm

# Ship it brotli-compressed: 47MB of wasm packs to ~12MB. Quality 11 takes a few
# minutes here and costs the consumer ~300ms of decompression once per process.
node -e '
  const fs = require("node:fs"), zlib = require("node:zlib")
  const raw = fs.readFileSync("swift_fmt.opt.wasm")
  fs.writeFileSync(process.argv[1], zlib.brotliCompressSync(raw, { params: {
    [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
    [zlib.constants.BROTLI_PARAM_LGWIN]: 24,
    [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length,
  }}))
' "$OUT"

rm -f swift_fmt.opt.wasm

echo "built $(du -h "$OUT" | cut -f1) -> packages/swift/swift_fmt.wasm.br"
