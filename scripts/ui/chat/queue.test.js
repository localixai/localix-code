//! The queue keeps messages in order; merging them, when the person asks, makes one message of all.
import { expect, test } from 'bun:test'
import { createQueue } from './queue'

function queued(...messages) {
  let state = { queue: [], paused: false }
  const sent = []
  const queue = createQueue({
    read: () => state, patch: (next) => { state = { ...state, ...next } }, ready: () => true,
    send: (message) => sent.push(message),
  })
  for (const message of messages) queue.add(message)
  return { queue, sent, state: () => state }
}

test('merging joins every waiting message into the first, words in order and each ref once', () => {
  const a = { kind: 'file', path: '/p/a.ts' }
  const b = { kind: 'file', path: '/p/b.ts' }
  const { queue, state } = queued(
    { text: 'fix the total', refs: [a] }, { text: '  ', refs: [a, b] }, { text: 'then run the tests' })
  const first = state().queue[0].id
  queue.merge()
  expect(state().queue).toEqual([{ id: first, text: 'fix the total\n\nthen run the tests', refs: [a, b] }])
})

test('one message or none: merging changes nothing', () => {
  const { queue, state } = queued({ text: 'only' })
  const before = state().queue
  queue.merge()
  expect(state().queue).toBe(before)
})

test('the merged message goes out as one, as the turn ends', () => {
  const { queue, sent } = queued({ text: 'one' }, { text: 'two' })
  queue.merge()
  queue.next()
  expect(sent).toEqual([{ text: 'one\n\ntwo', refs: [] }])
})
