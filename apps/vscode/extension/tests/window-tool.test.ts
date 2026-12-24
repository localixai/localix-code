/**
 * VS Code's `window` tool, its pure half: tab keys stay with what they name, what an agent types
 * reaches a terminal with Enter for each line break, and what a terminal answers is of the command
 * typed then, ending with it, on the text waited for or on the timeout. The window's tool first
 * among the editor's is the runtime's (`withWindow`).
 */
import { describe, expect, test } from 'bun:test'

import { typed, waitOf } from '@localix-code/runtime'

import type { Execution } from '../src/context/terminal-ring.ts'
import { executionText } from '../src/context/terminal-ring.ts'
import { TerminalScreen } from '../src/context/terminal-screen.ts'
import { Keys, placeText } from '@localix-code/runtime'

import { answerTo, ranText } from '../src/mcp/window-parts.ts'

describe('the window tool in VS Code', () => {
  test('a key stays with its thing, and a new thing never takes a gone one', () => {
    const keys = new Keys<string>('t')
    expect([keys.of('a'), keys.of('b'), keys.of('a')]).toEqual(['t1', 't2', 't1'])
    keys.keep(['b'])
    expect(keys.find('t1', ['b'])).toBeNull()
    expect(keys.of('c')).toBe('t3')
    expect(keys.find('t2', ['b', 'c'])).toBe('b')
  })

  test('a line break is Enter, and a wait is what was asked within its limit', () => {
    expect(typed('ls\nnpm test\r\n')).toBe('ls\rnpm test\r')
    expect(waitOf({})).toBe(1500)
    expect(waitOf({ yield_ms: 50 })).toBe(1500)
    expect(waitOf({ yield_ms: 4000 })).toBe(4000)
    expect(waitOf({ yield_ms: 90_000 })).toBe(30_000)
  })
})

describe('what the listing says of a tab', () => {
  test('where the person is in a file: the line, or the lines they selected', () => {
    expect(placeText({ from: 4, to: 4, empty: true })).toBe('line 5')
    expect(placeText({ from: 4, to: 4, empty: false })).toBe('a part of line 5 selected')
    expect(placeText({ from: 3, to: 5, empty: false })).toBe('lines 4-6 selected')
  })

  test('what a terminal runs, or how its last command ended', () => {
    expect(ranText('zsh', null)).toBe('zsh')
    expect(ranText('zsh', ran('npm test', '1 failed', 1))).toBe('zsh, `npm test`: exit code 1')
    expect(ranText('npm run dev', ran('npm run dev', ''))).toBe('npm run dev: running')
    expect(ranText('zsh', { ...ran('ls', ''), done: true })).toBe('zsh, `ls`: finished')
  })
})

/** A command that has written `output`. */
function ran(command: string, output: string, exit: number | null = null): Execution {
  const screen = new TerminalScreen()
  screen.write(output)
  return { command, screen, exit, done: exit !== null }
}

/** A terminal whose commands the test runs, and the time, passed by its own word. */
function terminal(first: Execution | null = null) {
  let last = first
  let now = 0
  let heard: (() => void)[] = []
  let timers: { readonly due: number; readonly end: () => void }[] = []
  const tell = () => {
    for (const one of heard.slice()) one()
  }
  return {
    followed: {
      last: () => last,
      listen: (on: () => void) => {
        heard.push(on)
        return () => void (heard = heard.filter((one) => one !== on))
      },
      after: (ms: number, end: () => void) => {
        const timer = { due: now + ms, end }
        timers.push(timer)
        return () => void (timers = timers.filter((one) => one !== timer))
      },
    },
    start: (command: string) => {
      last = ran(command, '')
      tell()
    },
    say: (output: string) => {
      last?.screen.write(output)
      tell()
    },
    end: (exit: number) => {
      if (last !== null) Object.assign(last, { exit, done: true })
      tell()
    },
    pass: (ms: number) => {
      now += ms
      for (const { due, end } of timers.slice()) if (due <= now) end()
    },
    listeners: () => heard.length,
  }
}

/** Whether `work` has an answer yet. */
const answered = (work: Promise<unknown>): Promise<boolean> =>
  Promise.race([work.then(() => true), Promise.resolve(false)])

const nothing = (): void => undefined

describe('what a terminal answers', () => {
  test('is the command typed now, never what the one before left there', async () => {
    const t = terminal(ran('npm test', '12 passed', 0))
    const answer = answerTo(t.followed, () => t.start('npm test'), {
      wanted: 'passed',
      ms: 9000,
      starts: 0,
    })
    t.say('1 failed, 11 passed')
    const { execution, shown } = await answer
    expect(execution?.screen.text()).toBe('1 failed, 11 passed')
    expect(shown).toBe(true)
    expect(t.listeners()).toBe(0)
  })

  test('ends with the command, its exit code told, though the text never showed', async () => {
    const t = terminal()
    const answer = answerTo(t.followed, () => t.start('npm test'), {
      wanted: 'ready',
      ms: 9000,
      starts: 0,
    })
    t.say('1 failed')
    t.end(1)
    const { execution, since, shown } = await answer
    expect(shown).toBe(false)
    expect(execution && executionText(execution, since)).toBe('$ npm test\n1 failed\n(exit code 1)')
  })

  test('the words of the command are not its output', async () => {
    const t = terminal()
    const answer = answerTo(t.followed, () => t.start('sleep 9; echo ready'), {
      wanted: 'ready',
      ms: 9000,
      starts: 0,
    })
    t.pass(9000)
    expect((await answer).shown).toBe(false)
  })

  test('typed into a program that runs, is what it says from then on', async () => {
    const t = terminal(ran('node', '> 1\n'))
    const answer = answerTo(t.followed, () => t.say('2 + 2\n4\n'), {
      wanted: '4',
      ms: 9000,
      starts: 0,
    })
    const { execution, since, shown } = await answer
    expect(shown).toBe(true)
    expect(execution && executionText(execution, since)).toBe('$ node\n2 + 2\n4\n(still running)')
  })

  test('is none when no command was heard, not the one before', async () => {
    const t = terminal(ran('ls', 'a.ts', 0))
    const answer = answerTo(t.followed, nothing, { wanted: null, ms: 1500, starts: 0 })
    t.pass(1500)
    expect((await answer).execution).toBeNull()
  })

  test('a command slow to start is given its time from when it did', async () => {
    const t = terminal()
    const answer = answerTo(t.followed, nothing, { wanted: null, ms: 1500, starts: 5000 })
    t.pass(4000)
    expect(await answered(answer)).toBe(false)
    t.start('npm test')
    t.say('12 passed')
    t.pass(1400)
    expect(await answered(answer)).toBe(false)
    t.pass(100)
    expect((await answer).execution?.screen.text()).toBe('12 passed')
  })

  test('one that never starts is waited for so long and no longer', async () => {
    const t = terminal()
    const answer = answerTo(t.followed, nothing, { wanted: null, ms: 1500, starts: 5000 })
    t.pass(5000)
    expect((await answer).execution).toBeNull()
    expect(t.listeners()).toBe(0)
  })
})
