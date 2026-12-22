/**
 * What a program's output leaves on a terminal, read as text: colours and titles gone, lines
 * written over, redraws of several lines, the shell's own mark, escapes cut between two chunks,
 * and what was said since a moment, though the top has been let go by then.
 */
import { describe, expect, test } from 'bun:test'

import { TerminalScreen } from '../src/context/terminal-screen.ts'

const E = '\u001B'

/** The screen after `chunks` were written to it. */
function screen(...chunks: readonly string[]): TerminalScreen {
  const made = new TerminalScreen()
  for (const chunk of chunks) made.write(chunk)
  return made
}

const textOf = (...chunks: readonly string[]): string => screen(...chunks).text()

/** The mark zsh leaves at the end of an output, as it is written on a row of `width`. */
const endMark = (width: number): string =>
  `${E}[1m${E}[7m%${E}[27m${E}[1m${E}[0m${' '.repeat(width)}\r \r`

describe('what an output leaves on the screen', () => {
  test('is its text, with no colours, titles, links or character sets', () => {
    expect(textOf(`${E}]633;C\u0007${E}[31mred${E}(B${E}[m ok\r\n`)).toBe('red ok\n')
    expect(textOf(`${E}]8;;https://x.dev${E}\\link${E}]8;;${E}\\ \u0007end`)).toBe('link end')
  })

  test('an escape cut between two chunks is still one', () => {
    expect(textOf('a', E, '[3', '1mb', `${E}]0;ti`, 'tle\u0007c')).toBe('abc')
    expect(textOf('done', `${E}[`)).toBe('done')
  })

  test('a line written over reads as it ended, not as every state it had', () => {
    expect(textOf('1%\r50%\r100%\r\nsaved\r\n')).toBe('100%\nsaved\n')
    // A shorter line over a longer one leaves its end, unless it was erased first.
    expect(textOf('downloading\rdone')).toBe('doneloading')
    expect(textOf(`downloading\r${E}[Kdone`)).toBe('done')
    expect(textOf(`- load${E}[2K${E}[1G+ load${E}[1G${E}[2Kloaded\n`)).toBe('loaded\n')
  })

  test('several lines drawn again are there once', () => {
    const redrawn = `${E}[2K${E}[1A${E}[2K${E}[1A${E}[2K${E}[G`
    expect(textOf('a: 1\nb: 1\n', `${redrawn}a: 2\nb: 2\n`)).toBe('a: 2\nb: 2\n')
    // One line of three, and back down.
    expect(textOf('a: 1\nb: 1\nc: 1\n', `${E}[3A\r${E}[2Ka: 9\r${E}[3Bend`)).toBe(
      'a: 9\nb: 1\nc: 1\nend',
    )
  })

  test('a cleared screen starts again', () => {
    expect(textOf(`run 1\nfailed\n${E}[2J${E}[3J${E}[Hrun 2\npassed`)).toBe('run 2\npassed')
    expect(textOf(`run 1\n${E}crun 2`)).toBe('run 2')
  })

  test("the shell's mark of where an output ends is not a part of it", () => {
    expect(textOf(`hello\r\n${endMark(20)}`)).toBe('hello\n')
    expect(textOf(`done 100%${endMark(11)}`)).toBe('done 100%')
  })
})

describe('what was said since a moment', () => {
  test('is what came after it, on its line and below', () => {
    const made = screen('name? ')
    const asked = made.mark()
    made.write('Ann\r\nhello Ann\r\n')
    expect(made.text(asked)).toBe('Ann\nhello Ann\n')
  })

  test('is told right though the top was let go since, and after a clear', () => {
    const made = new TerminalScreen(200)
    for (let line = 0; line < 40; line += 1) made.write(`line ${line}\n`)
    const then = made.mark()
    made.write('new\n')
    expect(made.text(then)).toBe('new\n')
    expect(made.text().length).toBeLessThanOrEqual(200)
    made.write(`${E}[2J${E}[Hafter\n`)
    expect(made.text(then)).toBe('after\n')
  })

  test('one line without an end stays within its bytes, its tail kept', () => {
    const made = new TerminalScreen(50)
    made.write(`${'x'.repeat(300)}END`)
    expect(made.text().length).toBe(50)
    expect(made.text().endsWith('END')).toBe(true)
  })
})
