/**
 * Settings' first line while there is no copy of localixd, from what the app's keeper tells: being
 * looked for, none, or an install at work; and what an update asked for came to.
 */
import { expect, test } from 'bun:test'

import { keeperTitle, NOTHING_TOLD, updatedWords } from '../src/home/keeper.ts'

test('with no copy, Settings says it is being set up, is not, or is being installed', () => {
  expect(keeperTitle(NOTHING_TOLD)).toBe('Setting Up…')
  expect(keeperTitle({ ...NOTHING_TOLD, looking: false })).toBe('Not Set Up')
  expect(keeperTitle({ ...NOTHING_TOLD, installing: '0.8.1' })).toBe('Updating…')
})

test('an update asked for says what it came to', () => {
  expect(updatedWords({ installed: '0.8.1' })).toBe('Updated: new chats use it.')
  expect(updatedWords({ newest: '0.8.0' })).toBe('Up to date.')
  expect(updatedWords({ failed: 'no newer localixd could be looked for' })).toBe(
    'no newer localixd could be looked for',
  )
  expect(updatedWords({ notKept: true })).toBe(
    'No copy Localix Code installed is here to update: it updates only its own.',
  )
})
