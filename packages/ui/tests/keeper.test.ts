/**
 * The status bar's localixd item and Settings' first line as the person reads them, from what the
 * app's keeper tells: nothing until a copy is found, its version at rest, an install at work, an
 * update that failed waiting on the person; and what an update asked for came to.
 */
import { expect, test } from 'bun:test'

import type { KeeperTold } from '../src/home/keeper.ts'
import { keeperItem, keeperTitle, NOTHING_TOLD, updatedWords } from '../src/home/keeper.ts'

const used = {
  program: '/Users/a/.localixd/bin/localixd',
  shown: '~/.localixd/bin/localixd',
  version: '0.8.0',
  from: 'kept up to date by Localix Code',
  kept: true,
}

test('nothing shows until the copy the chats use is found', () => {
  expect(keeperItem(NOTHING_TOLD)).toBeNull()
  expect(keeperTitle(NOTHING_TOLD)).toBe('Setting Up…')
  expect(keeperTitle({ ...NOTHING_TOLD, looking: false })).toBe('Not Set Up')
})

test('at rest the foot says nothing of it, and Settings says it runs, with no name or version', () => {
  const told: KeeperTold = { ...NOTHING_TOLD, used, looking: false }
  expect(keeperItem(told)).toBeNull()
  expect(keeperTitle(told)).toBe('Running')
})

test('an install at work shows with the working ring, before any copy is found', () => {
  const told: KeeperTold = { ...NOTHING_TOLD, installing: '0.8.1' }
  expect(keeperItem(told)).toEqual({
    words: 'Updating…',
    said: 'Localix Code is updating: open Settings',
    tone: 'busy',
  })
  expect(keeperTitle(told)).toBe('Updating…')
})

test('an update that failed waits on the person', () => {
  const failed = 'localixd 0.8.1 could not be installed: the signature is not the release key’s'
  const item = keeperItem({ ...NOTHING_TOLD, used, failed, looking: false })
  expect(item?.tone).toBe('warn')
  expect(item?.words).toBe('Update Failed')
  expect(item?.said).toBe(`${failed}: open Settings`)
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
