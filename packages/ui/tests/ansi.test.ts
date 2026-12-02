/**
 * Terminal output read into styled runs: SGR colours and attributes, extended colours folded to
 * the sixteen, other escapes dropped, carriage returns overwriting a line.
 */
import { expect, test } from 'bun:test'

import {
  applySgr,
  from256,
  nearestBase,
  parseAnsi,
  PLAIN,
  settleReturns,
  tailLines,
} from '../src/lib/ansi.ts'

const E = '\u001b'

test('plain text is one plain run', () => {
  expect(parseAnsi('hello')).toEqual([{ text: 'hello', style: PLAIN }])
})

test('colours and resets split runs', () => {
  const runs = parseAnsi(`${E}[32mok${E}[0m done`)
  expect(runs.map((run) => run.text)).toEqual(['ok', ' done'])
  expect(runs[0]?.style.fg).toBe(2)
  expect(runs[1]?.style).toEqual(PLAIN)
})

test('bright, background and attributes', () => {
  const style = applySgr(PLAIN, '1;3;4;91;44')
  expect(style).toMatchObject({ bold: true, italic: true, underline: true, fg: 9, bg: 4 })
  expect(applySgr(style, '22;39;49')).toMatchObject({
    bold: false,
    fg: null,
    bg: null,
    italic: true,
  })
  expect(applySgr(PLAIN, '102').bg).toBe(10)
})

test('256 and true colours fold to the nearest of the sixteen', () => {
  expect(from256(9)).toBe(9)
  expect(from256(196)).toBe(1)
  expect(from256(232)).toBe(0)
  expect(from256(255)).toBe(7)
  expect(applySgr(PLAIN, '38;2;0;200;120').fg).toBe(2)
  expect(applySgr(PLAIN, '48;5;21').bg).toBe(nearestBase(0, 0, 255))
})

test('codes after an extended colour still apply', () => {
  expect(applySgr(PLAIN, '38;5;196;1')).toMatchObject({ fg: 1, bold: true })
})

test('cursor moves, titles and hyperlinks are dropped', () => {
  const text = `${E}[2K${E}[1Gline${E}]0;title\u0007 ${E}]8;;https://x.dev${E}\\link${E}]8;;${E}\\`
  expect(
    parseAnsi(text)
      .map((run) => run.text)
      .join(''),
  ).toBe('line link')
})

test('a carriage return overwrites its line, CRLF stays a newline', () => {
  expect(settleReturns('10%\r50%\r100%\nnext\r\n')).toBe('100%\nnext\n')
})

test('long output keeps its tail', () => {
  const output = Array.from({ length: 10 }, (_, n) => `l${n}`).join('\n')
  expect(tailLines(output, 3)).toEqual({ text: 'l7\nl8\nl9', hidden: 7 })
  expect(tailLines('a\nb', 3)).toEqual({ text: 'a\nb', hidden: 0 })
})
