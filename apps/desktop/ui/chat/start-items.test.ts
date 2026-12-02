//! The start page offers only what applies, in its order.
import { expect, test } from 'bun:test'
import { startItems, type StartFacts } from './start-items'

const labels = (facts: StartFacts) => startItems(facts).map((row) => row.label)

test('a new chat offers context, commands and its history, and the editor and changes when there are', () => {
  expect(labels({ editor: null, changes: 0 })).toEqual(['Add Context…', 'Commands', 'Chat History'])
  expect(labels({ editor: { name: 'app.jsx' }, changes: 1 }))
    .toEqual(['Ask About app.jsx', 'Review 1 Change', 'Add Context…', 'Commands', 'Chat History'])
  expect(labels({ editor: null, changes: 3 })[0]).toBe('Review 3 Changes')
})

test('the rows that type a mark show it as their key', () => {
  const keys = Object.fromEntries(startItems({ editor: null, changes: 0 }).map((row) => [row.id, row.keys]))
  expect(keys).toEqual({ context: '@', commands: '/', history: '' })
})
