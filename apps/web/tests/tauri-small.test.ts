/**
 * The small window over the shell's commands and events: each call by the command the shell has, what it
 * tells parsed as it comes, and what cannot be read, or a command that did not go, said and never
 * thrown at the page.
 */
import { expect, test } from 'bun:test'

import type { ShellCalls } from '../src/host/platform/port.ts'
import { tauriSmallWindow } from '../src/host/platform/tauri-small.ts'

/** An answer a command fails with, as the shell gives it: a word or an error. */
const isRefused = (answer: unknown): answer is { readonly rejects: unknown } =>
  typeof answer === 'object' && answer !== null && 'rejects' in answer

function shell(answers: Readonly<Record<string, unknown>> = {}) {
  const asked: (readonly [string, unknown])[] = []
  const hearers = new Map<string, (payload: unknown) => void>()
  const warned: string[] = []
  const calls: ShellCalls = {
    invoke: (command, args) => {
      asked.push(args === undefined ? [command, null] : [command, args])
      const answer = answers[command]
      return isRefused(answer) ? Promise.reject(answer.rejects) : Promise.resolve(answer)
    },
    listen: async (event, heard) => {
      hearers.set(event, heard)
      return () => void hearers.delete(event)
    },
  }
  const small = tauriSmallWindow(calls, (text) => warned.push(text))
  return {
    small,
    asked,
    warned,
    hearers,
    tell: (name: string, payload?: unknown) => hearers.get(`small://${name}`)?.(payload),
  }
}

const turns = async () => {
  for (let at = 0; at < 6; at += 1) await Promise.resolve()
}

const THERE = { before: true }

test('each call is the shell’s command of its name', async () => {
  const { small, asked } = shell({ small_there: THERE })
  const at = { x: 1, y: 2, width: 3, height: 4 }
  const now = {
    session: 's1',
    project: '/w/shop',
    harness: 'codex',
    options: [{ option: 'model', value: 'x' }],
  }
  small.on(true)
  small.open()
  small.now(now)
  small.full(false)
  small.from(at)
  small.lands(at)
  small.lands(null)
  expect(await small.there()).toEqual(THERE)
  expect(asked).toEqual([
    ['small_on', { on: true }],
    ['small_open', null],
    ['small_now', { now }],
    ['small_full', { on: false }],
    ['small_from', { at }],
    ['small_lands', { at }],
    ['small_lands', { at: null }],
    ['small_there', null],
  ])
})

test('what the shell tells is heard until stopped, and what cannot be read is said', async () => {
  const { small, tell, warned, hearers } = shell()
  const heard: unknown[] = []
  const stop = small.hear((told) => heard.push(told))
  await turns()
  tell('home', { session: 's1', cwd: '/w/shop' })
  tell('home', { session: null, cwd: '/w/shop' })
  tell('home', { session: 's1' })
  tell('folds')
  expect(heard).toEqual([
    { kind: 'home', session: 's1', folder: '/w/shop' },
    { kind: 'home', session: null, folder: '/w/shop' },
    { kind: 'folds' },
  ])
  expect(warned).toEqual(['small://home could not be read'])
  stop()
  await turns()
  expect(hearers.size).toBe(0)
})

test('an app with no small window has none, and a command that did not go is said', async () => {
  const none = shell({ small_there: null, small_on: { rejects: 'no window' } })
  expect(await none.small.there()).toBeNull()
  none.small.on(true)
  await turns()
  expect(none.warned).toEqual(['small_on: no window'])
})
