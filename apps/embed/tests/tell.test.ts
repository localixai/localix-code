/** What the app is told: nothing twice, and a question of the agent's before everything else. */
import { expect, test } from 'bun:test'

import type { SessionId, ViewState } from '@localix-code/contracts'

import { changes, chatOf } from '../src/tell.ts'

const mode = {
  kind: 'select',
  id: 'mode',
  name: 'Mode',
  category: 'mode',
  value: 'bypassPermissions',
  choices: {
    groups: [
      {
        id: null,
        name: null,
        values: [{ value: 'bypassPermissions', name: 'Bypass', description: null, provider: null }],
      },
    ],
  },
}
const open = (turn: string, asks: number) =>
  ({
    draft: { options: [mode] },
    sessions: [],
    open: {
      s: {
        title: 'A chat',
        turn: { state: turn },
        asks: Array.from({ length: asks }, () => ({})),
        options: [mode],
      },
    },
  }) as unknown as ViewState
const route = { kind: 'session', session: 's' as SessionId } as const

test('a chat is told with its mode, and a question goes before the work', () => {
  const told = chatOf(open('running', 0), route)
  expect(told).toMatchObject({ chat: 's', title: 'A chat', state: 'working' })
  expect(told.mode).toEqual({ name: 'Bypass', unasked: true })
  expect(chatOf(open('running', 1), route).state).toBe('asking')
  expect(chatOf(open('idle', 0), { kind: 'home' })).toMatchObject({ chat: null, state: 'idle' })
})

test('the same is told once', () => {
  const sent: object[] = []
  const tell = changes((message) => void sent.push(message))
  tell({ a: 1 })
  tell({ a: 1 })
  tell({ a: 2 })
  expect(sent).toEqual([{ a: 1 }, { a: 2 }])
})
