# Third-party notices

`swift_fmt.wasm` is a compiled artifact that **embeds** the software below. The
sources are no longer visible in this tree — they are inside the binary — so
their licenses are reproduced here, as those licenses require.

Built by `build/swift_fmt/build.sh`; the versions are pinned there.

| Component | Version | License | Text |
|---|---|---|---|
| SwiftFormat | 0.64.7 | MIT | `SwiftFormat-LICENSE` |
| Swift standard library and Foundation | 6.4.2 | Apache-2.0 with Runtime Library Exception | `swift-runtime-LICENSE` |

Both are permissive and ask only for attribution.

SwiftFormat has no package dependencies. It is not shipped unmodified:
`build/swift_fmt/swiftformat-wasi.patch` gates the code that runs on Dispatch
queues behind `canImport(Dispatch)`, which the WASI SDK does not provide, and
adds one function, `formatSourceLikeStdin`, at the end of
`Sources/CommandLine.swift`.

The **Runtime Library Exception** is the reason this artifact can be shipped
without the usual Apache-2.0 obligations attaching to the code that links
against it. It is reproduced at the end of `swift-runtime-LICENSE`, as the Swift
project distributes it.

The Swift toolchain and the Swift SDK for WebAssembly are build-time
dependencies. They produce the artifact; only their runtime libraries end up
inside it, which is the last row above.

## Known gap

The artifact statically links **wasi-libc**, whose license text is not
reproduced here — it comes from inside the Swift SDK's WASI sysroot rather than
as a file the build unpacks. It is dual Apache-2.0-with-LLVM-exception / MIT;
both require attribution in binary redistributions. The text is upstream at
[WebAssembly/wasi-libc](https://github.com/WebAssembly/wasi-libc).
