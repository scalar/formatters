# Scalar Swift Formatter

[![Version](https://img.shields.io/npm/v/%40scalar%2Fswift-fmt)](https://www.npmjs.com/package/@scalar/swift-fmt)
[![Downloads](https://img.shields.io/npm/dm/%40scalar%2Fswift-fmt)](https://www.npmjs.com/package/@scalar/swift-fmt)
[![License](https://img.shields.io/npm/l/%40scalar%2Fswift-fmt)](https://www.npmjs.com/package/@scalar/swift-fmt)
[![Discord](https://img.shields.io/discord/1135330207960678410?style=flat&color=5865F2)](https://discord.gg/scalar)

Swift formatter that runs on plain Node. No Swift toolchain, no `swift` on `PATH`, no Xcode, no postinstall download.

---

Scalar is an open-source API platform for teams who want beautiful developer interfaces without vendor lock-in.

- **[API References](https://scalar.com/products/api-references/getting-started)** — Interactive API documentation from OpenAPI and AsyncAPI specs.
- **[Developer Docs](https://scalar.com/products/docs/getting-started)** — Write in Markdown/MDX, generate API references, sync with two-way Git.
- **[SDK Generator](https://scalar.com/products/sdk-generator/getting-started)** — Type-safe SDKs and CLIs in TypeScript, Python, Go, PHP, Java, and Ruby.
- **[API Client](https://scalar.com/products/api-client/getting-started)** — Open-source, offline-first Postman alternative built on OpenAPI.

20M+ monthly npm installs · 15,500+ GitHub stars · MIT licensed · [scalar.com](https://scalar.com)

---

```bash
npm i @scalar/swift-fmt
```

```js
import { format } from '@scalar/swift-fmt'

await format('func f(a:Int,b:Int)->Int{return a+b}')
// func f(a: Int, b: Int) -> Int {
//     return a + b
// }
```

Async because the first call decompresses the artifact, compiles it and boots
the module — about 0.45s. That work is cached, so a later call takes a few
milliseconds for a short file and 79ms on average over the corpus below.

Options are SwiftFormat's own command-line options, and they are handed to the
CLI's own argument parser, so each means what it means after `swiftformat`.
The ones most projects set have fields — `{ swiftVersion }`, `{ languageMode }`,
`{ indent }`, `{ maxWidth }` and the rule lists `{ rules }`, `{ enable }` and
`{ disable }` — and `{ args }` takes any other option, spelled as on the
command line. Anything you leave out keeps SwiftFormat's default.

```js
await format(source, { swiftVersion: '6.2', indent: 2, maxWidth: 120 })
await format(source, { disable: ['redundantSelf'], enable: ['isEmpty'] })
await format(source, { args: ['--wrap-arguments', 'before-first'] })
```

A project's `.swiftformat` file goes in as `{ config }`, its text, read the way
`--config` reads it; the other fields override it.

```js
import { readFileSync } from 'node:fs'

await format(source, { config: readFileSync('.swiftformat', 'utf8') })
```

## Formatting without awaiting

`formatSync` is for callers with no `await` to give — a code generator that
formats each file inside the synchronous builder that emits it, a template
renderer, a plugin hook that has to return a string.

```js
import { formatSync, init } from '@scalar/swift-fmt'

await init()
const formatted = formatSync(source)
```

Booting is the one thing that cannot be made synchronous, so `init` covers it
once and `formatSync` throws until it has. Everything after that already was
synchronous — `format` was only ever awaiting the boot, and both produce the
same bytes.

Prefer `format` where you can await: it needs no setup call and cannot throw that
error.

## It runs in the browser too

The import does not change — bundlers and browsers pick the `browser` export
condition on their own, and `format` has the same signature and returns the same
bytes. Only the wasm's route in differs: fetched rather than read from disk.

```js
import { format, init } from '@scalar/swift-fmt'

// Optional. The artifact resolves next to the module by default, which Vite,
// Rollup, webpack and a plain CDN handle unaided. esbuild does not rewrite
// `new URL(..., import.meta.url)`, so there it needs naming.
await init({ url: '/assets/swift_fmt.wasm.br' })

await format(source)
```

Run it in a worker. Booting compiles 47.2 MB of wasm, which is a visibly frozen
tab if it happens on the main thread.

This is the largest artifact in the repo by a wide margin. Load it behind an
explicit user action rather than on page load, and give it a worker — `init`
exists partly so that download can be scheduled deliberately.

The browser reads the same brotli artifact as Node (12.2 MB over the wire) and
expands it with `DecompressionStream('brotli')` where the engine has it, or a
208 KB wasm decoder where it does not — Chrome, today. Serving the artifact with
`Content-Encoding: br`, or serving an uncompressed `.wasm`, skips the decoder
entirely:

```js
await init({ url: '/assets/swift_fmt.wasm', encoding: 'none' })
```

## This is the real SwiftFormat, and the output is exact

This is **actual [SwiftFormat](https://github.com/nicklockwood/SwiftFormat)
0.64.7**, compiled to WebAssembly by the official
[Swift SDK for WebAssembly](https://www.swift.org/documentation/articles/wasm-getting-started.html).
It is not a reimplementation, so it does not drift. It is the release
[nishfmt](https://github.com/amritk/nishfmt) matches for Swift, so the two agree.

`test/native-conformance.test.ts` asserts byte-identical output against a
native `swiftformat` 0.64.7, over structs, generics, closures, async/await,
protocols, property wrappers, result builders, string interpolation, imports and
doc comments, under eight configurations: the defaults, a Swift version,
indentation and width, tabs, an explicit rule list, rules that are off by
default, a `.swiftformat` file with an override, and options passed as `args`.
It compares refusals as well as successes. That test *asserts* rather than
reports: any divergence is a real bug. It skips cleanly when no native
`swiftformat` 0.64.7 is around, so a toolchain-free checkout still passes.

The build was also checked against 1,552 real Swift files, 15.7 MB of source
from SwiftFormat's own sources and tests, swift-format, swift-syntax,
swift-argument-parser and swift-markdown. Every one came out byte-identical to
the native binary, both with the defaults and with a Swift version, two-space
indentation, a 100-column width and `--wrap-arguments before-first`.

**Upgrading from 0.3.** The package used to be Apple's
[swift-format](https://github.com/swiftlang/swift-format) 604.0.0. SwiftFormat
is a different tool with a different style — four-space indentation and no line
length by default, among much else — so the same source formats differently,
and the options are SwiftFormat's rather than swift-format's `Configuration`
keys. To keep swift-format, stay on 0.3.

## `format()` is the CLI's stdin path

`swiftformat` reads files, standard input and its configuration on Dispatch
queues, and the WASI SDK ships no libdispatch, so the CLI does not build for
wasm as it is. The build applies a patch,
[`build/swift_fmt/swiftformat-wasi.patch`](../../build/swift_fmt/swiftformat-wasi.patch),
that gates that code behind `canImport(Dispatch)`, and adds one function that
runs what `swiftformat stdin <options>` runs for the source it is handed: the
CLI's argument parser, its `--config` reader, its options, and its
`applyRules`. The rules then run in place rather than on a queue, in the same
order. The one thing that cannot carry over is the per-rule `--timeout`, which
needs a second thread to time a rule out from; here a rule runs to completion.

**The behaviour left out is configuration discovery.** For each file, the CLI
looks for `.swiftformat` and `.swift-version` files in the directories above
it. There is no file system here to search, so pass your project's
configuration in, as `{ config }` and `{ swiftVersion }`. On standard input the
CLI does not search either, unless it is given `--stdin-path`; that is the
invocation this package matches.

Worth knowing if you compare this package against your project's CLI output and
see a difference: check that both are using the same configuration before
concluding anything. A `.swiftformat` or `.swift-version` the CLI silently
picked up is by far the likeliest explanation.

## How it is built, and two things that bite

It ships as a 12.2 MB `swift_fmt.wasm.br`, built by
[`build/swift_fmt/build.sh`](../../build/swift_fmt/build.sh). It is committed,
so a fresh clone needs nothing extra; `bun run swift:build` rebuilds it. The
build downloads its own Swift toolchain and Swift SDK, so neither tests nor
consumers ever need one. It is built for speed, with `-O` and `wasm-opt -O3`,
because almost all of a format's time is spent inside SwiftFormat.

Two things about the build are load-bearing rather than incidental:

**The default wasm stack is too small.** It is 64KB, and SwiftFormat's rules
recurse into nested scopes and expressions, so deeply nested source traps with
`memory access out of bounds`. The build links with `-z stack-size=16777216`.
With it, an expression nested 5,000 parentheses deep formats as it does
natively; at 10,000 the wasm traps where the native binary does not.

**The SDK has to be named by id, not by triple.** The normal and embedded Swift
SDKs both declare `wasm32-unknown-wasip1`, so passing the triple is ambiguous
and resolves to the embedded one, which has no Foundation and cannot build
SwiftFormat.

## The module is a reactor

The artifact is a WASI *reactor*: it is instantiated once and its `run` export
is called per format, rather than being re-instantiated for each one.

The one case that drops the instance is a trap. A trap leaves the Swift runtime
mid-call with no way to unwind, so the cached instance is discarded and the
next call boots a fresh one — a crash costs an instantiate, not a process.

## Community

We are API nerds. You too? Let's chat on Discord: <https://discord.gg/scalar>

## License

MIT for this package's own source. The artifact embeds SwiftFormat, under MIT,
and the Swift standard library and Foundation, Apache-2.0 with the Runtime
Library Exception. All permissive; see
[`licenses/NOTICE.md`](./licenses/NOTICE.md).

Unlike the Java package, there is no redistribution restriction here — the whole
toolchain is open source, so a paid product that ships a copy is fine.
