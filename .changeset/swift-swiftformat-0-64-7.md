---
'@scalar/swift-fmt': minor
---

**Breaking:** the package now runs [SwiftFormat](https://github.com/nicklockwood/SwiftFormat) 0.64.7 in place of Apple's swift-format 604.0.0. SwiftFormat is the formatter nishfmt matches for Swift. It is a different tool with a different style, so the same source formats differently. For example, the default indentation is four spaces and there is no default line length.

The options change with it. `FormatOptions` is now SwiftFormat's command-line options: `swiftVersion`, `languageMode`, `indent`, `maxWidth`, the rule lists `rules`, `enable` and `disable`, `config` for the text of a `.swiftformat` file, and `args` for any other option, spelled as on the command line. They are parsed by the CLI's own argument parser, so an unknown option is the CLI's "Unknown option" error. swift-format's `Configuration` keys (`lineLength`, `indentation`, `rules` as a map, and the rest) are gone. To keep swift-format, stay on 0.3.

`format()` runs what `swiftformat stdin` runs: the CLI's argument parser, its `--config` reader and its rule pipeline. A build patch gates SwiftFormat's Dispatch code, which the WASI SDK cannot build, and on WASI the rules run in place, so `--timeout` has no effect. `test/native-conformance.test.ts` asserts byte-identical output against a native `swiftformat` 0.64.7 under eight configurations. The build was also checked against 1,552 real Swift files (SwiftFormat's own sources and tests, swift-format, swift-syntax, swift-argument-parser and swift-markdown), all identical to the native binary with the defaults and with a non-default option set.
