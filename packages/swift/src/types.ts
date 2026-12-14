/**
 * Options accepted by `format`.
 *
 * These are SwiftFormat's command-line options, because that is what they
 * become: each field is turned into the argument the `swiftformat` CLI takes,
 * and the module parses the list with the CLI's own argument parser. So a value
 * means here exactly what it means after `swiftformat`, an option it does not
 * know is the same "Unknown option" error, and anything left out keeps
 * SwiftFormat's default, which this package never restates.
 *
 * The typed fields are the options most projects set. `args` takes any other
 * option, spelled as on the command line.
 */
export type FormatOptions = {
  /**
   * The Swift compiler version the code targets, as `--swift-version`, e.g.
   * `'6.2'`. SwiftFormat disables the rules that depend on a newer Swift when
   * this is not given, and the CLI reads it from a `.swift-version` file, which
   * this package cannot look for.
   */
  swiftVersion?: string
  /** The Swift language mode, as `--language-mode`, e.g. `'6'`. Defaults from `swiftVersion`. */
  languageMode?: string
  /** Indentation, as `--indent`: a number of spaces, or `'tab'`. SwiftFormat's default is 4 spaces. */
  indent?: number | 'tab'
  /** The line length to wrap at, as `--max-width`. SwiftFormat's default is none. */
  maxWidth?: number
  /** Apply only these rules, as `--rules`. Replaces the default rule set. */
  rules?: string[]
  /** Rules to apply on top of the rule set, as `--enable`, e.g. rules SwiftFormat leaves off by default. */
  enable?: string[]
  /** Rules to leave out of the rule set, as `--disable`. */
  disable?: string[]
  /**
   * The text of a `.swiftformat` file, applied as `--config` applies one: its
   * options and rules come first, and the fields above override them. The CLI
   * would find this file by searching above the file it formats; this package
   * has no file system to search, so a project's file has to be read and passed
   * in.
   */
  config?: string
  /**
   * Any other command-line options, after the fields above, e.g.
   * `['--self', 'insert', '--wrap-arguments', 'before-first']`. Only options
   * that configure formatting are accepted - not `--lint`, `--output` and the
   * like, which choose what the CLI does with files.
   */
  args?: string[]
}

/**
 * Supplies the compiled wasm module, however this environment gets hold of it.
 *
 * There are two implementations - one reads the artifact from disk, one fetches
 * it - and each caches the compiled module itself, so this is called once per
 * boot rather than once per format.
 */
export type ArtifactSource = () => Promise<WebAssembly.Module>

/** The package's asynchronous entry point, exported by both builds as `format`. */
export type FormatFunction = (source: string, options?: FormatOptions) => Promise<string>

/**
 * The package's synchronous entry point, exported by both builds as `formatSync`.
 *
 * Usable only once `init` has resolved, because booting cannot be made
 * synchronous - the wasm has to be read or fetched, and compiled - and throws
 * with that instruction until then.
 */
export type FormatSyncFunction = (source: string, options?: FormatOptions) => string

/**
 * Boots the module, so that `formatSync` can be called afterwards.
 *
 * Optional for `format`, which boots on demand, and required exactly once before
 * the first `formatSync`. Awaiting it twice is harmless - the boot is cached, so
 * the second call resolves against the first. The browser build's `init` takes
 * an {@link InitOptions} as well, for pointing the package at its artifact.
 */
export type InitFunction = () => Promise<void>

/** What `createFormat` returns: the package's public functions over one artifact source. */
export type Formatters = {
  format: FormatFunction
  formatSync: FormatSyncFunction
  init: InitFunction
}

/**
 * The instance lifecycle `createBootModule` hands back.
 *
 * `peek` is what makes a synchronous format possible: it answers "is the module
 * ready" without an await, so a synchronous caller can be told to init rather
 * than being handed a promise it cannot use. `recycle` returns the replacement
 * so a trap can be recovered from on the same synchronous path.
 */
export type BootModule = {
  boot: () => Promise<SwiftFormatModule>
  peek: () => SwiftFormatModule | undefined
  recycle: () => SwiftFormatModule | undefined
}

/**
 * Options for the browser build's `init`, which is the seam for telling the
 * package where its artifact lives. Every field is optional; the defaults
 * resolve `swift_fmt.wasm.br` relative to the module and expand it here.
 */
export type InitOptions = {
  /** Where to fetch the artifact from. Defaults to the `.br` beside this package. */
  url?: string | URL
  /** The artifact itself, already in hand. Skips the fetch entirely. */
  bytes?: ArrayBuffer | ArrayBufferView
  /**
   * How the bytes at `url` are encoded. Defaults to `brotli`, matching the
   * committed artifact. Use `none` when the server sets `Content-Encoding: br`
   * - the browser will have expanded it before this package sees it - or when
   * `url` points at an uncompressed `.wasm`. Either skips the decoder, and with
   * it the 208KB download on engines without native brotli.
   */
  encoding?: 'brotli' | 'none'
}

/**
 * The module's `run` export, plus the memory it was instantiated with.
 *
 * `run` takes no arguments and returns a status code: source, arguments and
 * result all cross through the preopened `/work` directory rather than through
 * linear memory, so there is nothing to pass. See the Swift side for what each
 * status means.
 */
export type SwiftFormatModule = {
  /** Formats `/work/input.swift` into `/work/output.swift`, returning a status. */
  run: () => number
  /** The `/work` directory's contents, mutated between calls to hand input over and take output back. */
  workFiles: Map<string, unknown>
  /** Lines the module wrote to stderr during the current call, cleared before each one. */
  diagnostics: string[]
}
