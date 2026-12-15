# Architecture

## Overview

`formatters` provides code formatters — Ruby, Java, Kotlin, C#, Swift, PHP and Rust —
under one hard constraint: **formatting must work with nothing installed but
Node.** No Ruby install, no gems, no JVM, no .NET SDK, no Swift toolchain, no PHP
or Composer, no Rust toolchain, no native binaries, no postinstall downloads. The approach follows the
[`@wasm-fmt`](https://github.com/wasm-fmt) packages: ship the real formatter
compiled to WebAssembly rather than a reimplementation of it.

The PHP package is the one that ships a tool it did not compile, because PHP CS
Fixer is pure PHP and a maintained wasm PHP already exists — the released phar
*is* the reference tool, so compiling anything would only add drift.

Bun is the development toolchain — package manager, test runner, script runner.
It is never a runtime requirement of a published package. `bun run test:node`
loads each package under plain Node so the constraint is enforced, not assumed.

Ruby, Java, Kotlin, C#, Swift and Rust also run in a browser, behind a `browser`
export condition. PHP has no browser entry. That is an addition to the Node
constraint, never a relaxation of it: the Node entry stays the default and stays
free of anything a browser needs. `bun run test:browser` enforces the browser
half the same way `test:node` enforces the Node half, in real Chromium against
the built `dist`.

## The browser split

A package that runs in both places has exactly one environment-dependent
question — where do the wasm bytes come from — and the structure exists to keep
it to that one question.

```
src/
  format.ts              createFormat(source) — the whole formatter, environment-free
  boot-module.ts         createBootModule(source) — instantiation, environment-free
  compile-artifact.ts    Node: fs + zlib
  fetch-artifact.ts      browser: fetch + DecompressionStream
  decompress-brotli.ts   browser: native brotli, or a lazily imported wasm decoder
  index.ts               Node entry: createFormat(compileArtifact)
  index.browser.ts       browser entry: createFormat(fetched) + init
```

Each package exports `format`, `formatSync` and `init`. Booting is the only
asynchronous step there has ever been - fetching or reading the wasm, and
compiling it - so `formatSync` is the same code `format` runs after its await,
guarded by a `peek()` that answers "is it booted" without one. One limit shapes
it, measured rather than assumed: a browser main thread refuses both
`WebAssembly.Module` and `WebAssembly.Instance` above 8MB, so booting in a
browser always uses async `WebAssembly.instantiate` and only trap recovery tries
the synchronous form. Node has no such limit, and Ruby and Kotlin use that: their
Node sources read, decompress and compile synchronously, so their `formatSync`
needs no `init()` at all.

`format.ts` and `boot-module.ts` are factories over an artifact source rather
than importers of one. That is what lets both entry points share a single
implementation while the browser build never mentions `node:fs` — a bundler that
followed a `node:` import here would fail loudly, and a bundler that shimmed it
would fail quietly, which is worse.

Compression stays brotli on both sides. The artifact is committed once, and the
browser reads that same file; a gzip twin sized for browsers without native
brotli would cost 41–59% more over the wire *and* double what every Node install
carries for a file it never opens. The 208KB wasm decoder covers engines without
`DecompressionStream('brotli')` — Chrome, as of 141 — and is dynamically imported
so no Node process resolves it and no capable browser fetches it. `init` lets a
caller who serves the artifact themselves skip it entirely.

C# fits the same shape with one wrinkle: its assets are not all bytes. The .NET
runtime imports four `runtime/*.js` files as ES modules by URL, so those cannot
be handed over the way the assemblies are. Its resource loader answers those by
returning a URL string rather than a `Response` — the runtime accepts either —
and the URLs come from four *static* `new URL(name, import.meta.url)` literals.
Static matters: a bundler only rewrites the form it can read at build time, so
one literal per file is the difference between the assets being emitted and the
consumer being told to copy them. Verified against a real Vite build, which
emits all four hashed and still boots.

One caveat that applies everywhere: Vite, Rollup and webpack rewrite
`new URL(..., import.meta.url)`; esbuild does not. `init` is the escape hatch,
and the reason every browser entry has one.

## Repo structure

```
build/                  build pipelines for wasm artifacts
packages/               published npm packages, one per language
  <pkg>/src/            TypeScript sources, one function per file
  <pkg>/dist/           compiled output — what consumers import (gitignored)
  <pkg>/test/           integration tests and the plain-Node smoke test
scripts/                repo tooling
tsconfig.json           strict base config, shared by every package
tsconfig.build.json     the same, in emit mode
tsconfig.scripts.json   covers scripts/ and the build pipelines' scripts
tsconfig.node-smoke.json  the smoke tests, checked against built dist
```

Each `packages/*` directory is an independently published package with its own
README explaining exactly what it is and what it is not.

Packages are written in TypeScript and publish `dist`, so declarations are
generated from the source rather than hand-maintained beside it. A package's
`tsconfig.json` extends the root one and type-checks `src` and `test`; its
`tsconfig.build.json` adds `rootDir`/`outDir` and drops the tests. The build is
`tsc` followed by `tsc-alias -f`, which rewrites the extensionless relative
imports in the emitted JavaScript to the full specifiers Node's ESM resolver
requires.

`packages/*/test/node-smoke.ts` imports `dist` rather than `src`, because its
whole job is to exercise what a consumer actually gets. It runs under `node`,
not bun, and no build step turns it into JavaScript first — Node strips the
types itself, unflagged since 22.18 and 23.6, so `node --test` really is running
that file directly.

Because it resolves `dist/index.d.ts`, type-checking it asserts the *emitted*
public API against a real caller — worth having, but it needs a build. So it is
excluded from each package's `tsconfig.json` and checked by the root
`tsconfig.node-smoke.json` instead, which `test:node` runs after building. That
keeps `bun run types:check` working on a fresh clone.

The repo tooling in `scripts/` and the build pipelines' diagnostic scripts sit in
no package, so `tsconfig.scripts.json` covers them and `types:check` runs it
first. Its `include` lists directories rather than globbing `build/**`, because
each pipeline downloads a toolchain into a gitignored subdirectory and a glob
would pull whatever TypeScript those contain into the project.

Three JavaScript files are not ours to convert and must stay as they are:
`packages/csharp/runtime/*.js` and `packages/java/java_fmt.runtime.mjs`
are generated by the .NET and TeaVM toolchains and shipped verbatim, and
`build/csharp_fmt/main.mjs` is the csproj's `WasmMainJSPath`, which the .NET SDK
requires to be JavaScript.

## The exactness rule

This is the design principle everything else follows from.

A package is **exact** only when it *is* the reference formatter compiled to
wasm. A reimplementation — however careful, however close on the samples you
happened to test — is not exact, because a formatter's line-breaking heuristics
are emergent from its implementation rather than specified anywhere. The drift
is invisible until a consumer's CI runs the real tool in `--check` mode and
fails.

So every package states its reference tool by name, and every non-exact package
documents what diverges. Upgrading a status to exact requires a conformance test
that asserts byte-identical output against the real tool, not a test that
reports similarity.

The conformance test for an exact package **asserts**
(`packages/rust/test/native-conformance.test.ts`, for one): the package *is* the
reference tool, so any divergence is a real bug and it fails the build. A
non-exact package gets a **reporting** test instead — one that prints the
divergence rather than failing on it, so a dependency bump cannot grow the gap
silently. Either shape skips cleanly when the native tool is absent, so a
toolchain-free checkout still passes.

## Packages

### `@scalar/ruby-fmt` (`packages/ruby`)

Reference: **`rubocop --autocorrect --only Layout`** (RuboCop 1.92.3). Status:
**exact by test**, because it is a reimplementation.

One wasm artifact, `rbcop_fmt.wasm.br`:
[rbcop](https://github.com/costajohnt/rbcop), RuboCop 1.92.2 reimplemented in
Rust on Prism, built by `build/rbcop_fmt/build.sh` as a WASI reactor from
upstream at a pinned commit, with `rbcop-wasm.patch` on top and
`rbcop-rubocop-1.92.3.patch`, which ports RuboCop 1.92.3's Layout changes.

**It corrects Layout within the line structure it is handed; it does not
reprint.** That is the whole of what RuboCop's Layout department does, and it
is the right shape for line-structured input such as generated code, which is
what the package is mostly given. It is not a pretty-printer and must not be
described as one: `def x; a; b; end` comes out as it went in.

It used to be two tools. A reprinter - CRuby compiled to wasm, with a pretty-
printing gem in it - ran first, and this pass second. That half went because it
cost far more than it bought on generated input: ~330 MB of linear memory per
VM that never shrank and had to be recycled, ~0.5 s of async-only boot, and
over 6,737 generated `.rb` and `.rbi` files 180 s of formatting against 14 s for
this pass alone, with nothing the pass alone got wrong. Do not bring a reprinter
back to fix a line-structure complaint; that belongs to whatever generates the
input.

**The exactness rule applies in the form it takes for a reimplementation.**
`test/rubocop-conformance.test.ts` is the whole of the evidence: it runs the real
`RuboCop::CLI`, pinned to the four gems in `build/rbcop_fmt/Gemfile` (the
versions rbcop's own parity gates ran against), over the same raw input with the
same config, and asserts byte-identity at the default width and at 80 - over its
samples and over any corpus named by `RUBY_FMT_CONFORMANCE_CORPUS`. Where RuboCop
reports an infinite loop and gives up on a file, the package has to reject it.
Corpus runs found three rbcop bugs: one is fixed by `rbcop-wasm.patch`, one
upstream, and the third went away when RuboCop 1.92.3 stopped flagging the
guard clause it was about. Bump `RBCOP_COMMIT` only with a corpus run, and move
the oracle pins with it; drop `rbcop-rubocop-1.92.3.patch` once the pinned rbcop
targets 1.92.3.

**`printWidth` is `Layout/LineLength`'s `Max`, defaulting to 120,** RuboCop's
own default, so that the no-options output is stock RuboCop's. `rubocopConfig`
merges over the config one level deep, so a caller naming that cop wins over
`printWidth`.

**The entry refuses unparseable input up front.** RuboCop would report
`Lint/Syntax` and correct nothing, the source would come back unchanged, and the
output check - which exists to catch a correction that broke the syntax - would
blame the pass. `build/rbcop_fmt/entry/src/lib.rs` parses the input with Prism
first and reports the line and message instead.

`src/rbcop.ts` hosts the module through `@bjorn3/browser_wasi_shim`, so the Node
and browser builds run the same file over an in-memory filesystem. It caches
every resolved config inside the instance (resolving one costs ~30x a typical
pass), turns configs that need Ruby - ERB, remote `inherit_from` - into errors
rather than letting rbcop skip them, and drops an instance that traps, since a
Rust panic aborts on wasm. The replacement is instantiated synchronously
wherever the engine allows it, which is everywhere but a browser main thread.
The instance does not leak, so nothing is recycled.

### `@scalar/java-fmt` (`packages/java`)

Reference: **google-java-format**. Status: exact.

Runs actual google-java-format 2.0.0, javac's own parser included, compiled to
WasmGC by **TeaVM**. `format()` is async because the first call decompresses and
compiles the module; the module is cached, so later calls are milliseconds.

**There are two build pipelines, and the shipped artifact is the TeaVM one.**
`build/java_fmt/build.sh` (GraalVM Web Image) came first and still works;
`build/java_fmt_teavm/build.sh` replaced it as the source of the published
bytes. Both are exact — each produces byte-identical output on a 669-file
corpus to the native CLI running on the JDK whose javac it embeds: JDK 21 for
TeaVM, GraalVM's JDK 25 for Web Image. They differ from each other only where
those two javacs do. From JDK 23 javac reads `///` comments as Markdown doc
comments, and google-java-format 2.0.0 formats them as such (30 of the 1338
comparisons, all files with `///` comments). Otherwise the difference is
licensing.
The Web Image artifact embeds Oracle code under the GFTC, which permits
redistribution only where no fee is charged for the artifact or for anything
bundling it; the TeaVM artifact's only non-permissive component is javac's
parser, GPLv2 **with the Classpath Exception**, which explicitly permits linking
into a product distributed under terms of your choice. Keep the Web Image
pipeline: it is permitted for internal and hosted use, it is the *unpatched*
reference, and running the corpus through both is evidence neither one alone
provides.

**The TeaVM build is a fork of three projects, not a toolchain flag.** It
compiles a patched TeaVM from source, patches google-java-format's sources, and
supplies stub classes for JDK internals. Details are in the package README; the
shape to keep in mind is that the patches live in
`build/java_fmt_teavm/patches/` as diffs against pinned upstream checkouts, so
each one is reviewable and can be dropped as it lands upstream.

**The six patched google-java-format sites are version probes, and the build
proves it.** Each reflects into javac to cope with a JDK version difference, and
each has one answer on the pinned JDK 21. Before any wasm is built, the same
corpus is formatted on a plain JVM by the stock jar and by the patched one:
669/669 identical. That is what lets the exactness claim survive the patches —
the conformance test then compares the wasm against the *stock* jar, never the
patched one.

**Node 24.15, not 22 and not 24.0.** Node 22 has WasmGC and formats correctly,
but V8's wasm optimizer grows without bound on this module (~100MB/s) until the
process is killed, so a process that formatted anything would never exit. V8 13
does not, and neither does JavaScriptCore, so bun is unaffected. The minor is a
second, unrelated thing: TeaVM emits the final wasm exception-handling proposal
(`try_table`, opcode 0x1f, over `exnref`), which V8 takes on Node 22, rejects at
compile time on 24.0 through 24.14, and takes again from 24.15.0.
`boot-module.ts` checks for both and throws; the Node smoke test skips with the
reason rather than hanging. The opcode check is a feature probe — a 28-byte
module it tries to compile — because bun reports a Node version below the floor
and runs the artifact fine, so a version comparison would be wrong there.

That floor is why CI pins Node by exact version. `node-version: 24` is not a
pin: setup-node serves it from the runner image's tool cache, so the job gets
whichever 24.x the image ships, and an image predating 24.15.0 fails both
packages at compile time.

**`format()` replicates the CLI pipeline, not `Formatter.formatSource`.** The
tool runs four steps — format, `RemoveUnusedImports`, `ImportOrderer`,
`StringWrapper` — and the last three are on by default. Wrapping only
`formatSource` leaves imports untouched and text blocks unreflowed, which is a
real divergence from the named reference. Keep the order: it is
`FormatFileCallable`'s.

**The generated runtime ships with the wasm and is not optional.** Neither
backend emits a standalone module — both depend on JavaScript-provided imports,
so neither can run under `wasmtime` and there is no `.wasm`-only version of the
package. TeaVM's runtime is an ES module exporting `load`, so it is imported
directly; Web Image's was CommonJS and had to be `.cjs` because it read
`__filename`.

**Hand `load` the bytes, never a path.** Given a path, TeaVM's runtime reads the
file through `fs.promises.open` and a web stream, which leaves a handle Node
counts as live — a process that formatted anything would then never exit. The
package decompresses the artifact itself and passes the buffer.

**No `wasm-opt` pass.** Binaryen 123 rewrites TeaVM's exception handling into a
form V8 rejects (`type error in branch[0] (expected (ref exn), got exnref)`) at
every optimisation level. Fix problems in the compiler, not in the bytes.

**The module has no filesystem and no stdin.** Source crosses as a string in
both directions, and failures cross as a status-prefixed string, because a Java
exception reaching JavaScript arrives as a proxy object with no readable
message.

**Notes that belong to the Web Image pipeline**, which still lives in
`build/java_fmt/build.sh`: it needs Oracle GraalVM, because `--tool:svm-wasm`
ships only there — Community Edition answers `Unknown name in option
specification`. And `--initialize-at-build-time=…java.Trees` in it is not an
optimisation: `Trees`' class initializer looks up a `VarHandle` through a `Class`
resolved at run time, the analysis cannot fold it, and the generic
`VarHandles.makeFieldHandle` drags in accessors for every primitive type — whose
`float`/`double` compare-and-set crashes the WasmGC backend. Do not remove it to
"clean up" the flag list.

### `@scalar/kotlin-fmt` (`packages/kotlin`)

Reference: **ktfmt** (0.65). Status: **exact by test**, because it is a
reimplementation.

One wasm artifact, `kotlin_fmt.wasm.br`: [ktrs](https://github.com/Hexay/ktrs),
ktfmt reimplemented in Rust with its own port of the Kotlin compiler's lexer and
parser, built by `build/kotlin_fmt/build.sh` from upstream at a pinned release
commit. `build/kotlin_fmt/entry` is a small crate over `ktrs-fmt` that exposes
plain exports; nothing in ktrs is patched.

**It is `wasm32-unknown-unknown` and imports nothing.** Formatting is a pure
function of a string, so there is no WASI and no shim: `src/kotlin-formatter.ts`
instantiates it with an empty import object. Options cross as integers, a
negative one meaning "the style's value", so ktrs's presets stay the only copy of
ktfmt's defaults. The module is 864 KB - under the 8 MB a browser main thread
allows synchronously - so instantiation is synchronous everywhere, and after a
trap the next call re-instantiates from the cached module.

**Traps are the engine's stack, mostly.** Wasm calls run on the engine's native
stack, so how deeply ktrs's recursive parser can nest is V8's or JSC's limit,
not the module's: a larger linker stack measured no deeper. It is still deeper
than ktfmt, whose JVM overflows at 2,000 nested parentheses. A panic aborts on
this target and traps the same way.

**Source is parsed as a script**, which is how ktfmt reads stdin and how the
TeaVM build parsed everything (ktfmt 0.64 always parsed `temp.kts`). A `.kt`
file would be held to a stricter grammar that rejects top-level statements.
The conformance test writes `.kts` files so the oracle parses the same way.

**The exactness rule applies in the form it takes for a reimplementation.**
`test/ktfmt-conformance.test.ts` is the evidence: it runs the real ktfmt
release jar, version `KTFMT_VERSION` in `build.sh` and checksum-pinned by
`build/kotlin_fmt/ktfmt.sh`, which CI runs, and asserts byte-identity and
identical diagnostics in every style, over its samples and any corpus named by
`KOTLIN_FMT_CONFORMANCE_CORPUS`. Over okhttp and kotlinx.coroutines (1,699
files) it matched every file in every configuration. Bump `KTRS_COMMIT` only
with a corpus run, and move `KTFMT_VERSION` to the release that ktrs version
tracks.

**It replaced ktfmt compiled by TeaVM**, which was exact by construction. That
build cost a Node 24.15 floor, an async-only boot, a 0.82 MB artifact, a patched
copy of ktfmt's `Parser` and patches to the TeaVM fork. It is in git history
as `build/java_fmt_teavm/kotlin-probe`. The fork patches it alone needed are
still in `build/teavm`, because removing one changes the Java module.

**Licensing is unrestricted.** ktrs is MIT OR Apache-2.0; the Kotlin compiler,
IntelliJ, ktfmt, google-java-format and ec4j code it ports is Apache-2.0, and
`licenses/NOTICE.md` carries those notices. No JDK code is in the module.

### `@scalar/csharp-fmt` (`packages/csharp`)

Reference: **CSharpier**. Status: exact.

Runs actual CSharpier 1.3.0, Roslyn's own C# parser included, compiled to wasm
by the .NET 10 `browser-wasm` toolchain — the same Mono-on-wasm runtime Blazor
uses, reached through the `wasmconsole` template, which targets Node rather than
a browser. It works because CSharpier's whole formatting surface for a `.cs`
file is one static string-in/string-out call with no I/O behind it.

`format()` is async because the first call decompresses the archive and boots
the runtime; the module is cached, so later calls are milliseconds.

**`dotnet format` was never the target.** It is a whitespace fixer that runs
over an MSBuild workspace and wants a `.csproj`, a restored dependency graph and
an `.editorconfig`, none of which exist inside a module with no filesystem.
CSharpier parses and re-prints from scratch, which is the shape that compiles.

**WASI is a dead end for .NET.** The `wasi-experimental` workload has been
broken for over a year and .NET 10 shipped without WASI support, so
`browser-wasm` is the only live route. It also gives a better boundary than the
Java package has: `[JSExport]` marshals `int`/`bool`/`string` natively, so
options cross as real arguments rather than an encoded spec string.

**`InvariantGlobalization=true` reorders using directives.** It is the obvious
size knob for a wasm build and it is wrong here. CSharpier orders usings with
`StringComparison.InvariantCultureIgnoreCase`, a linguistic comparison; without
ICU, .NET degrades that to ordinal and `using SomeCompany._Word;` sorts *after*
`MWord`. Two files in the conformance corpus caught it. ICU costs ~0.8MB and is
not optional — `format.test.ts` guards it with a sorting case.

**`Diagnostic.ToString()` traps the AOT build.** It dies with "null function or
function signature mismatch", a known Mono wasm AOT problem with generic virtual
dispatch. A probe build established that `Id`, `GetMessage()` and the line span
are all fine, so `CSharpFmt.cs` assembles the same text from those instead of
giving up AOT — which is worth keeping, because it is 4x on every format.

**`TrimMode=full` is safe here, but only checkable by running.** Roslyn and
CSharpier both emit `IL2104` trim warnings, so the linker's own signal is "maybe
broken". The 613-file corpus is what proves it is not. Do not change trimming
without re-running it.

**The artifact is split in two, and the split is forced.** The four `.js` files
are ES modules the runtime imports by URL, so they must be real files.
Everything else is fetched through `dotnet.withResourceLoader`, which accepts a
`Response`, so 21MB of assemblies and ICU data ships as one 4.2MB brotli
archive. That hook is why this package needs no equivalent of the Java
package's `fs.promises.readFile` interception.

**`WasmSingleFileBundle` does not work.** It fails on Linux with
`EmitBundleObjectFiles` dying on a broken pipe, which is why the archive is
packed by hand in `build/csharp_fmt/build.sh`.

### `@scalar/swift-fmt` (`packages/swift`)

Reference: **SwiftFormat** (nicklockwood/SwiftFormat). Status: exact.

Runs actual SwiftFormat 0.64.7, the formatter nishfmt matches for Swift,
compiled by the official Swift SDK for WebAssembly from swift.org. Not the
SwiftWasm fork, and not a reimplementation. Until 0.4 this package was Apple's
swift-format; it moved so both repos format Swift with the same tool.

`format()` is async because the first call decompresses and boots the module;
the module is cached, so later calls take a few milliseconds for a short file.

**The CLI is compiled, with Dispatch gated out.** SwiftFormat's file walk,
worker queue, config cache and `--timeout` run on Dispatch, and the WASI SDK
ships no libdispatch. `build/swift_fmt/swiftformat-wasi.patch` puts each of
those behind `#if canImport(Dispatch)` and, in `applyRules`, runs the rules in
order on the calling thread, which is what the CLI does for one file minus the
timeout. It also adds `formatSourceLikeStdin`, which runs the CLI's own
`preprocessArguments`, `--config` reader, `Options(...)` and `applyRules`, the
steps `swiftformat stdin <options>` takes. `build.sh` applies the patch to a
clean checkout of the tag, and the patch is `git diff` of that checkout, so
regenerating it is one command.

**Options cross as command-line arguments,** parsed by that same CLI parser.
The typed `FormatOptions` fields are spelled as flags by `toArguments`, so an
unknown or malformed option fails with the CLI's own message and this repo
holds no copy of SwiftFormat's defaults. A `config` string is written as
`/work/.swiftformat` and passed as `--config`. The one behaviour left out is
discovering `.swiftformat` and `.swift-version` files above a path; standard
input without `--stdin-path` does not search either, and that is the
invocation the conformance test compares against.

**The module is a WASI reactor, and it does not leak.** It is instantiated once
and `run` is called per format. Linear memory is 53MB after boot and 61MB after
all 1,552 corpus files (15.7MB of source), so there is no recycling to do,
except after a trap, which leaves the Swift runtime mid-call and so drops the
cached instance.

**Nothing may go in `main.swift`.** Under `-mexec-model=reactor` `main` is never
called, so top-level code never runs and file-scope declarations in that file
are never initialised. They do not error: integer constants read as 0 and
strings read as empty, so every status code the wrapper returned came back as
"success" while no output was ever written. The implementation lives in
`format.swift`, where globals initialise lazily on first access like any other
Swift global. The wrapper target builds in Swift 5 language mode, because it
assigns the CLI's mutable static `CLI.print` hook.

**Two build flags are load-bearing.** `-z stack-size=16777216`, because the
default 64KB wasm stack traps with `memory access out of bounds` on nested
source long before the native tool would; with 16MB, parentheses nested
5,000 deep format as they do natively, and 10,000 trap. And the SDK must be named by **id**
(`swift-6.4.2-RELEASE_wasm`), not by triple: the normal and embedded SDKs both
declare `wasm32-unknown-wasip1`, and the ambiguity resolves to the embedded
one, which has no Foundation.

**It is 12MB, the largest artifact in the repo.** 47MB of wasm, built with
`-O` and `wasm-opt -O3` because almost all of a format's time is spent inside
SwiftFormat.

**Licensing is unrestricted,** unlike the Java package: SwiftFormat is MIT, and
the Swift standard library and Foundation are Apache-2.0 with the Runtime
Library Exception, so a paid product may ship a copy.

### `@scalar/php-fmt` (`packages/php`)

Reference: **PHP CS Fixer**. Status: exact.

Runs the official php-cs-fixer 3.95.30 phar, unmodified, on actual PHP 8.4
compiled to WebAssembly. It works because PHP CS Fixer is pure PHP and a
maintained wasm PHP already exists, so there is nothing to compile.

`format()` is async because the first call decompresses the phar and boots PHP;
the instance is cached, so later calls are ~290ms.

**Nothing is compiled here, and that is deliberate.** Every other package
compiles its reference tool because no wasm build of it exists. The released
phar *is* PHP CS Fixer, so `build/php_fmt/build.sh` downloads the pinned
release, sanity-checks the stub and signature marker, and brotli-compresses it
(3.6MB → 0.45MB committed). Building from source would only add a copy that
could drift from the release, which is the exactness rule pointed at ourselves.

**The runtime is a dependency, not part of the artifact.** PHP comes from
`@php-wasm/node-8-4`, which is what pins the PHP version. Do not "simplify" this
to the `@php-wasm/node` meta-package it sits under: that one depends on
`fs-ext-extra-prebuilt`, which ships prebuilt `.node` binaries and runs an
install script — the exact two things this repo exists to avoid — and on every
PHP from 7.4 to 8.5, turning a 66MB install into 463MB. Its file locking and
WebSocket networking also hold Node's event loop open, so a process that formats
a file and returns never exits.

**`format()` drives the `fix` command in-process, not by executing the phar.**
PHP's CLI SAPI is one-shot: the first `php.cli()` call on a runtime works and
every one after it silently does nothing, handing back unformatted input with a
zero exit code. Rotating to a fresh runtime per format works but costs ~900ms
against ~290ms. The embed SAPI reached through `php.run()` is reusable and,
unlike the Ruby VM, does not leak memory. It drives the `Application`'s `fix`
command rather than assembling a `Runner`, because the pipeline around the
fixers is part of what the tool is and `Runner`'s constructor changes between
minor versions while the command's does not.

**Known bug, worked around — the descriptor leak.** `Config`'s constructor calls
`ParallelConfigFactory::detect()`, whose CPU-core finders shell out through
`proc_open`. There are no subprocesses in wasm, so each attempt failed and
leaked the pipes it opened, and `FixCommand` builds a `Config` on every format
whatever the input. After ~100 formats the guest descriptor table filled and the
runtime trapped, after which every call failed with `File descriptor value too
large` — an error naming nothing to do with the cause. `boot-php.ts` sets
`disable_functions` so the finders fail before opening anything; detection falls
through to its own fallback and reports one core, which a single-file format
wants anyway. `test/descriptor-leak.test.ts` holds the line at 150 consecutive
formats. Do not remove that ini setting.

**Caller options never become PHP source.** Rules, indent and line ending travel
as JSON through `/work/config.json` and are read with `json_decode`; the two PHP
driver scripts are written once at boot and interpolate only this package's own
path constants. Rules are arbitrary nested structures, and a rule name built
into PHP source could close the literal it sits in.

**Unparseable input throws.** PHP CS Fixer skips a file it cannot parse and still
exits zero, which would hand the caller their own input back and call it
formatted. The driver checks with the same `token_get_all($source, TOKEN_PARSE)`
the tool's own linter uses.

**Configuration discovery is missing**, as with Swift: the tool walks the
filesystem for a `.php-cs-fixer.php` and there is no filesystem to walk, so a
project's settings have to be read and passed in.

### Rust — the `prettyplease` package, and why it was right to remove it

There was once a `packages/rust` wrapping `prettyplease`, and it is still the
clearest illustration of the exactness rule. It was a *different* formatter
wearing the Rust name: it dropped non-doc comments, because syn discards them
during tokenisation, and its output never survived `cargo fmt --check`. No
package beats a package that quietly is not the tool it names, and the current
package would not exist if that reasoning had been softened instead of acted on.

The removal also recorded a second conclusion — that rustfmt "cannot compile to
wasm at all" — and that part was wrong. The premise was right: `rustc-dev`
genuinely is not distributed for `wasm32-*`. The inference was not, because the
compiler crates can be *built* for wasm rather than downloaded. Worth
remembering as a pattern: "the toolchain does not ship it" is a fact about
distribution, and it was mistaken here for a fact about the code.


### `@scalar/rust-fmt` (`packages/rust`)

Reference: **rustfmt**. Status: exact.

Runs actual rustfmt compiled to `wasm32-wasip1`, verified byte-identical against
the native binary across rustfmt's entire 345-file `tests/source` corpus.

This is the package whose build is least like the others, because rustfmt is not
a normal crate: it opens with `#![feature(rustc_private)]` and links eight
compiler crates from the sysroot. rustup ships those in `rustc-dev`, which is
published for host targets only — no wasm target exists, and no amount of
`rustup target add` produces one. `build/rust_fmt/SPIKE.md` is the full account;
the short version is that the compiler crates are ordinary Rust wanting
bootstrap's *environment* rather than bootstrap itself, so plain cargo
cross-compiles them once `CFG_RELEASE` and five siblings are set.

Three things about the build are load-bearing rather than incidental.

**rustfmt is built as a member of the `rust-lang/rust` workspace**, not from a
standalone checkout. Standalone, rustfmt and the compiler crates resolve
different versions of `tracing`, `annotate_snippets` and `ignore`, and no
arrangement of `--extern` reconciles them. As a workspace member cargo unifies
the graph and the conflict does not arise.

**The compiler crates are injected by an `RUSTC_WRAPPER`, not `RUSTFLAGS`.**
Cargo probes rustc with `--print=file-names` to learn target details, and an
`--extern` in `RUSTFLAGS` breaks that probe with an error that names neither
cause nor cure. The wrapper skips probes and host builds and adds the flags
only to real wasm compilations.

**The version pin is values that move together.** rustfmt's output is welded
to the compiler it parses with, so the stable release in the root
`rust-toolchain.toml` and `RUST_COMMIT` in `build.sh` must agree. The toolchain
file is the repo's only Rust pin, shared with `build/rbcop_fmt`, and the
compiler's feature gates are unlocked with `RUSTC_BOOTSTRAP=1` rather than by
using a nightly. The conformance test reads `RUST_COMMIT` back and
skips unless the native `rustfmt` on hand reports that same commit. Comparing
against a different rustfmt would fail for the wrong reason, which is worse than
not comparing.

**Configuration does not go through `rustfmt.toml`.** Every path through
rustfmt's `load_config` reaches `fs::canonicalize`, which Rust's standard library
does not implement on `wasm32-wasip1` at all — so a config file on the JavaScript
side could never be read. Options are applied through `Config::override_value`
instead, the same code path as `rustfmt --config key=value`, which keeps the
option names, the value grammar and the defaults rustfmt's own.

## Vendored sources

`packages/*/vendor/` holds third-party sources copied verbatim, with versions
pinned in a `VERSIONS.json` alongside them. Never hand-edit vendored files —
re-vendor and bump the pin instead. Biome is configured to ignore them.

## Design principles

- **Compile the real tool.** Every exact target is exact because it ships the
  reference implementation rather than an approximation of it.
- **Be loud about gaps.** A yellow status with a written explanation is worth
  more than a green one that quietly diverges.
- **No build step where none is needed.** The one build a package does have is
  `tsc`, which buys generated declarations that cannot fall out of step with the
  code they describe.
- **Never interpolate user source into a host language.** Source crosses into a
  module as bytes or as a file in the guest filesystem, never as code: a Ruby
  string literal, for one, evaluates `#{...}` inside double quotes, and JSON
  escaping does not escape `#`.
