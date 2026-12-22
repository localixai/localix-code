/**
 * A code block typed into the terminal: one command stands at the prompt for the person to run,
 * and a block of several lines, which a shell runs as they come, is asked about first with its
 * lines shown and goes in only on their word.
 */
import { beforeEach, describe, expect, test } from 'bun:test'

import { standInVscode } from './support/vscode.ts'

const typed: unknown[][] = []
const asked: { options: Record<string, unknown>; labels: readonly string[] }[] = []
/** Whether the person presses the question's button. */
const person = { agrees: false }
const terminal = {
  show: () => undefined,
  sendText: (...args: unknown[]) => void typed.push(args),
}

standInVscode({
  window: {
    activeTerminal: terminal,
    createTerminal: () => terminal,
    showWarningMessage: async (
      _text: string,
      options: Record<string, unknown>,
      ...labels: string[]
    ) => {
      asked.push({ options, labels })
      return person.agrees ? labels[0] : undefined
    },
  },
})
const { codeToTerminal } = await import('../src/editor/code-block.ts')

beforeEach(() => {
  typed.length = 0
  asked.length = 0
  person.agrees = false
})

describe('a code block typed into the terminal', () => {
  test('is one command left for Enter, whatever ends it', async () => {
    for (const text of [
      'ls -la',
      'ls -la\n',
      'ls -la\r',
      'ls -la\r\n',
      'ls -la\n ',
      'ls -la\n\u001B',
    ])
      await codeToTerminal(text)
    expect(typed).toEqual(Array.from({ length: 6 }, () => ['ls -la', false]))
    expect(asked).toEqual([])
  })

  test('carries no key but its own characters and tabs', async () => {
    await codeToTerminal('printf\t"a\u0003\u001B[A"\u007F')
    expect(typed).toEqual([['printf\t"a[A"', false]])
  })

  test('of several lines is asked about with its lines, and not typed unless agreed', async () => {
    await codeToTerminal('echo one\necho two\n')
    await codeToTerminal('echo one\recho two')
    expect(typed).toEqual([])
    expect(asked).toHaveLength(2)
    expect(asked[0]).toEqual({
      options: { modal: true, detail: 'echo one\necho two' },
      labels: ['Run 2 Lines'],
    })
  })

  test('runs whole, once, when the person agreed', async () => {
    person.agrees = true
    await codeToTerminal('echo one\necho two\n')
    expect(typed).toEqual([['echo one\necho two', true]])
  })
})
