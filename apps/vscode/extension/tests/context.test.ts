/**
 * What chips read at send: the problems' text (errors first, `file:line:col`, the caps and how
 * many were left out) and the terminal ring (a few per terminal, bounded bytes, escapes dropped).
 */
import { describe, expect, test } from 'bun:test'

import type { Problem } from '../src/context/problems-text.ts'
import { problemsText } from '../src/context/problems-text.ts'
import { executionText, stripAnsi, TerminalRing } from '../src/context/terminal-ring.ts'

const problem = (line: number, severity: Problem['severity'], message = 'bad'): Problem => ({
  path: 'src/a.ts',
  line,
  column: 2,
  severity,
  message,
  source: 'ts 2304',
})

describe('problemsText', () => {
  test('errors first, one line each with place, severity, message and source', () => {
    const out = problemsText([problem(9, 'warning', 'unused'), problem(3, 'error', 'no\nname')])
    expect(out.text).toBe(
      'src/a.ts:3:2 error: no name [ts 2304]\nsrc/a.ts:9:2 warning: unused [ts 2304]',
    )
  })

  test('the count cap says how many were left out', () => {
    const many = Array.from({ length: 5 }, (_, index) => problem(index + 1, 'error'))
    const out = problemsText(many, 2)
    expect(out.shown).toBe(2)
    expect(out.left).toBe(3)
    expect(out.text.endsWith('(3 more left out)')).toBe(true)
  })

  test('the byte cap holds', () => {
    const many = Array.from({ length: 50 }, (_, index) =>
      problem(index + 1, 'error', 'x'.repeat(100)),
    )
    const out = problemsText(many, 200, 1000)
    expect(Buffer.byteLength(out.text) - '(00 more left out)'.length).toBeLessThanOrEqual(1000)
    expect(out.left).toBeGreaterThan(0)
  })

  test('none is said', () => {
    expect(problemsText([]).text).toBe('No problems.')
  })
})

describe('TerminalRing', () => {
  test('keeps the last few commands of each terminal', () => {
    const ring = new TerminalRing(2, 1000)
    for (const command of ['a', 'b', 'c']) ring.start('zsh', command)
    ring.start('bash', 'z')
    expect(ring.last('zsh')?.command).toBe('c')
    expect(ring.last('bash')?.command).toBe('z')
  })

  test('stays within its bytes, keeping the tail of a long output', () => {
    const ring = new TerminalRing(4, 50)
    const first = ring.start('zsh', 'old')
    ring.append('zsh', first, 'x'.repeat(30))
    const last = ring.start('zsh', 'new')
    ring.append('zsh', last, `${'y'.repeat(60)}END`)
    expect(ring.last('zsh')?.output.endsWith('END')).toBe(true)
    expect((ring.last('zsh')?.output.length ?? 0) + 'new'.length).toBeLessThanOrEqual(50)
  })

  test('escapes are dropped and the text says how it ended', () => {
    expect(stripAnsi('\u001B[31mred\u001B[0m\u001B]633;A\u0007 ok')).toBe('red ok')
    const ring = new TerminalRing()
    const run = ring.start('zsh', ' bun test ')
    ring.append('zsh', run, 'pass\n')
    expect(executionText(run)).toBe('$ bun test\npass\n(still running)')
    ring.end(run, 1)
    expect(executionText(run)).toBe('$ bun test\npass\n(exit code 1)')
  })

  test("a terminal's line ends read as plain line breaks, however the chunks split them", () => {
    const ring = new TerminalRing()
    const run = ring.start('zsh', 'echo a; echo b')
    ring.append('zsh', run, 'a\r\nb\r')
    ring.append('zsh', run, '\nc\r\n')
    ring.end(run, 0)
    expect(executionText(run)).toBe('$ echo a; echo b\na\nb\nc\n(exit code 0)')
  })

  test('object keys isolate terminals with identical names when one closes', () => {
    const first = { name: 'zsh' }
    const second = { name: 'zsh' }
    const ring = new TerminalRing<{ readonly name: string }>()
    ring.start(first, 'npm test')
    ring.start(second, 'bun build')
    ring.forget(first)
    expect(ring.last(first)).toBeNull()
    expect(ring.last(second)?.command).toBe('bun build')
  })
})
