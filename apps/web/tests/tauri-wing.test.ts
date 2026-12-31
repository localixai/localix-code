/**
 * Localix Wing over the shell's commands and events: each call by the command the shell has, what it
 * tells parsed as it comes, and what cannot be read, or a command that did not go, said and never
 * thrown at the page.
 */
import { expect, test } from 'bun:test'

import type { ShellCalls } from '../src/host/platform/port.ts'
import { tauriWing } from '../src/host/platform/tauri-wing.ts'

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
  const wing = tauriWing(calls, (text) => warned.push(text))
  return {
    wing,
    asked,
    warned,
    hearers,
    tell: (name: string, payload?: unknown) => hearers.get(`wing://${name}`)?.(payload),
  }
}

const turns = async () => {
  for (let at = 0; at < 6; at += 1) await Promise.resolve()
}

const THERE = { reads: true, sees: false }

test('each call is the shell’s command of its name', async () => {
  const { wing, asked } = shell({ wing_there: THERE })
  const at = { x: 1, y: 2, width: 3, height: 4 }
  const now = {
    session: 's1',
    project: '/w/shop',
    harness: 'codex',
    options: [{ option: 'model', value: 'x' }],
  }
  wing.on(true)
  wing.open()
  wing.look()
  wing.now(now)
  wing.full(false)
  wing.from(at)
  wing.lands(at)
  wing.lands(null)
  wing.allow('reads')
  expect(await wing.there()).toEqual(THERE)
  expect(asked).toEqual([
    ['wing_on', { on: true }],
    ['wing_open', null],
    ['wing_look', null],
    ['wing_now', { now }],
    ['wing_full', { on: false }],
    ['wing_from', { at }],
    ['wing_lands', { at }],
    ['wing_lands', { at: null }],
    ['wing_allow', { what: 'reads' }],
    ['wing_there', null],
  ])
})

test('what the shell tells is heard until stopped, and what cannot be read is said', async () => {
  const { wing, tell, warned, hearers } = shell()
  const heard: unknown[] = []
  const stop = wing.hear((told) => heard.push(told))
  await turns()
  tell('there', THERE)
  tell('there', { reads: 1 })
  tell('home', { session: 's1', cwd: '/w/shop' })
  tell('home', { session: null, cwd: '/w/shop' })
  tell('home', { session: 's1' })
  tell('folds')
  expect(heard).toEqual([
    { kind: 'there', there: THERE },
    { kind: 'home', session: 's1', folder: '/w/shop' },
    { kind: 'home', session: null, folder: '/w/shop' },
    { kind: 'folds' },
  ])
  expect(warned).toEqual(['wing://there could not be read', 'wing://home could not be read'])
  stop()
  await turns()
  expect(hearers.size).toBe(0)
})

test('an app with no Wing has none, and a command that did not go is said', async () => {
  const none = shell({ wing_there: null, wing_on: { rejects: 'no window' } })
  expect(await none.wing.there()).toBeNull()
  none.wing.on(true)
  await turns()
  expect(none.warned).toEqual(['wing_on: no window'])
})

/** What the page is told, asks and says where the shell answers so. */
async function hears(answer: unknown): Promise<readonly unknown[]> {
  const { wing, asked, warned } = shell({ anywhere_tell: answer })
  return [await wing.mayHear(), asked, warned]
}

test('whether it may hear is the shell’s to say, and a shell that cannot leaves it to the page', async () => {
  const asks = [['anywhere_tell', { what: 'hears', args: {} }]]
  expect(await hears({ hears: false })).toEqual([false, asks, []])
  expect(await hears({ hears: true })).toEqual([true, asks, []])
  expect(await hears({ rejects: 'no question is called hears' })).toEqual([
    true,
    asks,
    ['whether the microphone may be heard: no question is called hears'],
  ])
  expect(await hears(null)).toEqual([
    true,
    asks,
    ['whether the microphone may be heard: it could not be read'],
  ])
})
