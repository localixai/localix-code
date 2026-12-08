import { expect, test } from 'bun:test'

import { changedFlags, flagKeeper } from './flags'

test('only a flag that changed is told, a cleared one as a no', () => {
  expect(changedFlags({}, { 'welcome-seen': true })).toEqual([['welcome-seen', true]])
  expect(changedFlags({ a: true }, { a: true })).toEqual([])
  expect(changedFlags({ a: true }, {})).toEqual([['a', false]])
})

test('a page told the flags at its start tells back only what changes after', () => {
  const told: Array<[string, boolean]> = []
  const keep = flagKeeper({ 'hint-seen': true }, (name, yes) => told.push([name, yes]))
  keep({ 'hint-seen': true })
  expect(told).toEqual([])
  keep({ 'hint-seen': true, 'welcome-seen': true })
  keep({ 'hint-seen': true, 'welcome-seen': true })
  expect(told).toEqual([['welcome-seen', true]])
})
