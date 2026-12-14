// Verifies that SwiftFormat running on wasm produces byte-identical output to
// the same version running natively.
//
// This one asserts rather than reports: the package IS SwiftFormat, so any
// divergence is a real bug rather than a known stylistic gap.
//
// Skipped unless a native `swiftformat` of the pinned version is found - on
// PATH, or at $SWIFTFORMAT - so a toolchain-free checkout still passes. Another
// version is skipped rather than compared: SwiftFormat's output changes between
// releases, and comparing it would fail for the wrong reason.
//
// The native side reads standard input from `/`, without `--stdin-path`, which
// is the one way the CLI looks for no `.swiftformat` or `.swift-version` file.
// The module has no file system to search, so any other way would compare two
// different configurations.

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { toArguments } from '../src/format'
import { format } from '../src/index'
import type { FormatOptions } from '../src/types'
import { describe, expect, it } from 'bun:test'

const SWIFTFORMAT = process.env['SWIFTFORMAT'] ?? 'swiftformat'

/** The SwiftFormat release the artifact is built from, read from the build script's pin. */
const pinned = ((): string | undefined => {
  const buildScript = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../build/swift_fmt/build.sh')
  return fs.readFileSync(buildScript, 'utf8').match(/SWIFTFORMAT_VERSION:-([0-9.]+)/)?.[1]
})()

const version = ((): string | undefined => {
  try {
    return execFileSync(SWIFTFORMAT, ['--version'], { encoding: 'utf8' }).trim()
  } catch {
    return undefined
  }
})()

const skipReason = (): string => {
  if (version === undefined) {
    return 'swiftformat is not installed'
  }
  return version === pinned
    ? version
    : `${version} is not the pinned ${pinned} - set SWIFTFORMAT to a swiftformat ${pinned}`
}
const reason = skipReason()
const skip = version !== pinned

/** Runs native SwiftFormat on standard input, returning its output or `undefined` if it refused. */
const runNative = (source: string, options: FormatOptions): string | undefined => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'swift-fmt-conformance-'))
  try {
    // The arguments are the package's own, so `--config .swiftformat` is
    // resolved here the way the module resolves it in its `/work`.
    if (options.config !== undefined) fs.writeFileSync(path.join(directory, '.swiftformat'), options.config)
    const args = toArguments(options).map((arg) => (arg === '.swiftformat' ? path.join(directory, arg) : arg))
    return execFileSync(SWIFTFORMAT, ['stdin', '--quiet', ...args], {
      input: source,
      encoding: 'utf8',
      cwd: '/',
      stdio: ['pipe', 'pipe', 'ignore'],
    })
  } catch {
    return undefined
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

/** Runs the wasm build, returning its output or `undefined` if it refused. */
const runWasm = async (source: string, options: FormatOptions): Promise<string | undefined> => {
  try {
    return await format(source, options)
  } catch {
    return undefined
  }
}

const SAMPLES: Record<string, string> = {
  'struct and methods': `import Foundation
struct Point{var x:Int
var y:Int
func distance(to other:Point)->Double{
let dx=Double(x-other.x)
    let dy = Double( y - other.y )
return (dx*dx+dy*dy).squareRoot()}}`,
  'enum and switch': `enum Direction{case north,south,east,west}
func describe(_ d:Direction)->String{switch d{
case .north:return "north"
case .south: return "south"
case .east:return "east"
case .west:return "west"}}`,
  'generics and where clauses': `func merge<T:Comparable,U>(_ a:[T],_ b:[T],transform:(T)->U)->[U] where U:Hashable{
return (a+b).sorted().map(transform)}`,
  'closures and trailing closures': `let points=[1,2,3].map{n in n*2}.filter{$0>2}.reduce(0){acc,n in acc+n}
DispatchQueue.main.async(execute:{print("done")})`,
  'async and await': `func load(from url:URL)async throws->Data{
let (data,response)=try await URLSession.shared.data(from:url)
guard let http=response as? HTTPURLResponse,http.statusCode==200 else{throw URLError(.badServerResponse)}
return data}`,
  'protocols and extensions': `protocol Drawable{func draw()}
extension Drawable where Self:Equatable{func drawTwice(){draw();draw()}}`,
  'property wrappers and attributes': `@propertyWrapper struct Clamped{
private var value:Int
var wrappedValue:Int{get{value}set{value=min(max(newValue,0),100)}}
init(wrappedValue:Int){self.value=wrappedValue}}`,
  'comments and doc comments': `// a leading comment
/// A doc comment.
/// - Parameter x: the value
func f(x:Int)->Int{/* inline */ return x}`,
  'string literals and interpolation': `let name="world"
let greeting="hello \\(name)"
let multiline="""
    indented
    lines
    """`,
  'long argument lists': `func configure(withFirstParameter first:String,secondParameter second:Int,thirdParameter third:Bool,fourthParameter fourth:Double)->String{return "\\(first)\\(second)\\(third)\\(fourth)"}`,
  'result builders': `@resultBuilder struct Builder{static func buildBlock(_ parts:String...)->String{parts.joined()}}`,
  'nested types and generics': `struct Container<Element>{
struct Index:Comparable{let offset:Int
static func<(lhs:Index,rhs:Index)->Bool{lhs.offset<rhs.offset}}
private var storage:[Element]=[]}`,
  'redundant self and optional init': `class A{var x:Int?=nil
func f(){self.x=1;if let x=self.x{print(x)}}}`,
  'imports and file header': `import UIKit
import Foundation
@testable import App
let x = 1`,
  'a syntax error': 'struct Broken {',
}

/** Configurations each sample is run under, chosen to reach options, rule lists and a config file. */
const CONFIGURATIONS: Record<string, FormatOptions> = {
  defaults: {},
  'a Swift version': { swiftVersion: '6.2' },
  'indent and width': { indent: 2, maxWidth: 60 },
  tabs: { indent: 'tab' },
  'only some rules': { rules: ['indent', 'spaceAroundOperators', 'sortImports'] },
  'rules off by default turned on': { enable: ['wrapConditionalBodies', 'blankLinesBetweenImports', 'isEmpty'] },
  'a config file and an override': {
    config: '--swift-version 5.10\n--indent 3\n--self insert\n--disable redundantSelf\n',
    maxWidth: 80,
  },
  'other options': { args: ['--wrap-arguments', 'before-first', '--max-width', '50', '--allman', 'true'] },
}

describe('native-conformance', () => {
  for (const [label, options] of Object.entries(CONFIGURATIONS)) {
    it.skipIf(skip)(`matches native swiftformat (${reason}) with ${label}`, async () => {
      for (const [name, source] of Object.entries(SAMPLES)) {
        const wasm = await runWasm(source, options)
        expect(`${name}: ${wasm}`).toBe(`${name}: ${runNative(source, options)}`)
      }
    })
  }

  // A refusal has to be the same refusal, not just a refusal: the message is
  // what a caller reports.
  it.skipIf(skip)('refuses an unknown option with the CLI message', async () => {
    let message = ''
    try {
      execFileSync(SWIFTFORMAT, ['stdin', '--quiet', '--nope', '1'], { input: 'let x = 1', cwd: '/', stdio: 'pipe' })
    } catch (error) {
      message = String((error as { stderr: Buffer }).stderr).trim()
    }
    expect(message).toStartWith('error: ')
    await expect(format('let x = 1', { args: ['--nope', '1'] })).rejects.toThrow(message.slice('error: '.length))
  })
})
