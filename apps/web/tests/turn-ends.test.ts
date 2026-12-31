/** A program is ended with the turn it was begun in, as far as this page is told of that; a chat it is told nothing of ends nothing. */
import { expect, test } from 'bun:test'

import type { ViewState } from '@localix-code/contracts'

import { turnEnds } from '../src/host/spot/turn-ends.ts'

type Turn = 'idle' | 'running' | 'waiting'

/** A machine's chats: `chat` as the list tells of it and as the page has it open. */
function chats(row: Turn | null, open: { readonly state: Turn; readonly since: number } | null) {
  const now = { row, open, orderAt: 1, updatedAt: 3 }
  const view = () =>
    ({
      sessions:
        now.row === null
          ? []
          : [
              { id: 'chat', turn: now.row, orderAt: now.orderAt, updatedAt: now.updatedAt },
              { id: 'other', turn: 'idle' },
            ],
      open: now.open === null ? {} : { a: { id: 'chat', turn: now.open } },
    }) as unknown as ViewState
  return { now, ends: () => turnEnds(view, 'chat') }
}

test('a turn that is over in the list has ended, whatever the page last had open', () => {
  const at = chats('running', { state: 'idle', since: 1 })
  const isOver = at.ends()
  expect(isOver()).toBe(false)
  at.now.row = 'waiting'
  expect(isOver()).toBe(false)
  at.now.row = 'idle'
  expect(isOver()).toBe(true)
})

test('a chat that was not seen at work is not seen to end, until it is seen at work', () => {
  const at = chats('idle', { state: 'idle', since: 1 })
  const isOver = at.ends()
  expect(isOver()).toBe(false)
  at.now.row = 'running'
  expect(isOver()).toBe(false)
  at.now.row = 'idle'
  expect(isOver()).toBe(true)
  expect(chats(null, null).ends()()).toBe(false)
})

test('the next turn is another one, though nothing was seen between the two', () => {
  const at = chats('running', { state: 'running', since: 1 })
  const isOver = at.ends()
  expect(isOver()).toBe(false)
  at.now.open = { state: 'running', since: 2 }
  expect(isOver()).toBe(true)
})

test('a chat the page has not open begins another turn by what the person writes', () => {
  const at = chats('running', null)
  const isOver = at.ends()
  expect(isOver()).toBe(false)
  at.now.orderAt = 2
  expect(isOver()).toBe(true)
})

test('an answer of the agent’s begins no other turn, though nobody knows when the person wrote', () => {
  const at = chats('running', null)
  Object.assign(at.now, { orderAt: 3 })
  const isOver = at.ends()
  Object.assign(at.now, { orderAt: 4, updatedAt: 4 })
  expect(isOver()).toBe(false)
})
