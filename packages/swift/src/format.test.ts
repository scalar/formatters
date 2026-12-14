// Imports the wired entry point rather than `createFormat`, because `format`
// bound to the on-disk artifact is what a Node consumer actually gets.
import { format, formatSync, init } from './index'
import { describe, expect, it } from 'bun:test'

describe('format', () => {
  // SwiftFormat keeps the first member on the brace's line, as the author wrote
  // it, and indents the rest with its default four spaces.
  it('formats a struct body', async () => {
    const out = await format('struct P{var x:Int\nvar y:Int}')
    expect(out).toBe('struct P { var x: Int\n    var y: Int\n}\n')
  })

  it('is idempotent', async () => {
    const once = await format('func f(a:Int,b:Int)->Int{return a+b}')
    expect(once).toBe('func f(a: Int, b: Int) -> Int {\n    return a + b\n}\n')
    expect(await format(once)).toBe(once)
  })

  it('indents with the configured width', async () => {
    const out = await format('struct P{var x:Int\nvar y:Int}', { indent: 2 })
    expect(out).toBe('struct P { var x: Int\n  var y: Int\n}\n')
  })

  it('indents with tabs', async () => {
    const out = await format('struct P{var x:Int\nvar y:Int}', { indent: 'tab' })
    expect(out).toBe('struct P { var x: Int\n\tvar y: Int\n}\n')
  })

  it('wraps at the configured width', async () => {
    const source = 'let xs = [oneValue, twoValue, threeValue, fourValue, fiveValue, sixValue]\n'
    const narrow = await format(source, { maxWidth: 40 })
    expect(narrow.split('\n').length).toBeGreaterThan(source.split('\n').length)
    expect(await format(source)).toBe(source)
  })

  it('preserves comments', async () => {
    const out = await format('// leading\nstruct A{ /* inner */ }')
    expect(out).toMatch(/\/\/ leading/)
    expect(out).toMatch(/\/\* inner \*\//)
  })

  it('handles UTF-8 without corrupting bytes', async () => {
    const out = await format('let s="héllo wörld 🌍"')
    expect(out).toBe('let s = "héllo wörld 🌍"\n')
  })

  it('applies only the listed rules', async () => {
    const source = 'import Foundation\nimport AppKit\nlet x  =  1\n'
    expect(await format(source, { rules: ['sortImports'] })).toBe('import AppKit\nimport Foundation\nlet x  =  1\n')
  })

  it('disables a rule', async () => {
    const source = 'import Foundation\nimport AppKit\n'
    expect(await format(source, { disable: ['sortImports'] })).toBe(source)
  })

  it('reads a .swiftformat file passed as config, and lets the fields override it', async () => {
    const source = 'struct P{var x:Int\nvar y:Int}'
    expect(await format(source, { config: '--indent 2\n' })).toBe('struct P { var x: Int\n  var y: Int\n}\n')
    expect(await format(source, { config: '--indent 2\n', indent: 3 })).toBe(
      'struct P { var x: Int\n   var y: Int\n}\n',
    )
  })

  it('passes other command-line options through args', async () => {
    const source = 'struct P{var x:Int\nvar y:Int}'
    expect(await format(source, { args: ['--indent', '2'] })).toBe('struct P { var x: Int\n  var y: Int\n}\n')
  })

  // The CLI's own parser reads the arguments, so its error is the CLI's.
  it('rejects an unknown option the way the CLI does', async () => {
    await expect(format('struct A{}', { args: ['--nope', '1'] })).rejects.toThrow(
      'Unknown option --nope. Did you mean --nil-init?',
    )
  })

  it('rejects an option that does not configure formatting', async () => {
    await expect(format('struct A{}', { args: ['--lint'] })).rejects.toThrow('Unknown option --lint')
  })

  it('reuses one module across calls', async () => {
    const [a, b] = await Promise.all([format('struct A{}'), format('struct B{}')])
    expect(a).toBe('struct A {}\n')
    expect(b).toBe('struct B {}\n')
  })

  // The tokenizer's error comes back as the message, worded as the CLI prints it.
  it('rejects invalid syntax with the parser error', async () => {
    await expect(format('struct Broken {')).rejects.toThrow('Unexpected end of file at 1:16.')
  })

  it('keeps formatting after a syntax error', async () => {
    await expect(format('struct Broken {')).rejects.toThrow()
    expect(await format('struct A{}')).toBe('struct A {}\n')
  })

  it('leaves empty input untouched', async () => {
    expect(await format('')).toBe('')
  })
})

describe('formatSync', () => {
  it('produces the same bytes as the async format', async () => {
    const source = 'struct P{var x:Int\nvar y:Int}'
    const expected = await format(source)
    expect(formatSync(source)).toBe(expected)
  })

  it('reports a parse failure rather than returning the source unchanged', async () => {
    await init()
    expect(() => formatSync('struct {{{ not swift')).toThrow()
  })

  it('stays usable after a failed format', async () => {
    await init()
    expect(() => formatSync('struct {{{ not swift')).toThrow()
    expect(formatSync('struct A{}')).toBe('struct A {}\n')
  })

  it('returns a string rather than a promise, which is the whole point', async () => {
    await init()
    const result = formatSync('struct A{}') as unknown
    expect(result).toBeString()
    expect(result).not.toHaveProperty('then')
  })
})
