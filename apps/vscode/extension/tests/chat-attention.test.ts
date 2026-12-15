/**
 * An agent waiting for the person: with no chat on screen a question or a finished turn shows on
 * the chat view's badge and in the status bar; opening any chat clears both and lets what was
 * told once be told again; with a chat on screen nothing is held.
 */
import { describe, expect, test } from 'bun:test'

import type { AttentionEvent, Held, StatusView } from '@localix-code/core'

import { ChatAttention } from '../src/notify/attention.ts'

const status = (change: Partial<StatusView> = {}): StatusView => ({
  phase: 'ready',
  settled: false,
  running: 0,
  waiting: 0,
  background: 0,
  limit: null,
  plans: [],
  ...change,
})

function setup(): {
  readonly attention: ChatAttention
  readonly screen: { visible: boolean }
  readonly badges: (AttentionEvent | null)[]
  readonly bar: Held[]
  readonly forgot: number[]
} {
  const screen = { visible: false }
  const badges: (AttentionEvent | null)[] = []
  const bar: Held[] = []
  const forgot: number[] = []
  const attention = new ChatAttention({
    visible: () => screen.visible,
    badge: (event) => void badges.push(event),
    show: (_status, held) => void bar.push(held),
    forget: () => void forgot.push(1),
  })
  return { attention, screen, badges, bar, forgot }
}

describe('what waits while no chat is on screen', () => {
  test('a question and a finished turn are on the badge and in the status bar', () => {
    const { attention, badges, bar } = setup()
    attention.status(status({ running: 2 }))
    attention.status(status({ running: 1, waiting: 1 }))
    attention.status(status({ waiting: 1 }))
    expect(badges.at(-1)).toMatchObject({
      count: 2,
      title: '1 question waits for you · 1 agent finished',
    })
    expect(bar.at(-1)).toEqual({ asks: 1, finished: 1 })
  })

  test('opening a chat clears both, once, and lets what was told be told again', () => {
    const { attention, screen, badges, bar, forgot } = setup()
    attention.status(status({ running: 1 }))
    attention.status(status())
    expect(badges.at(-1)?.count).toBe(1)
    screen.visible = true
    attention.visibility()
    expect(badges.at(-1)).toBeNull()
    expect(bar.at(-1)).toEqual({ asks: 0, finished: 0 })
    attention.visibility()
    expect(forgot).toHaveLength(2)
    expect(badges.filter((badge) => badge === null)).toHaveLength(2)
  })

  test('a chat on screen holds nothing', () => {
    const { attention, screen, badges } = setup()
    screen.visible = true
    attention.status(status({ running: 1 }))
    attention.status(status({ waiting: 1 }))
    expect(badges.every((badge) => badge === null)).toBe(true)
  })
})
