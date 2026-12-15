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
  expect(keeperTitle(NOTHING_TOLD)).toBe('Looking for localixd…')
  expect(keeperTitle({ ...NOTHING_TOLD, looking: false })).toBe('localixd is not installed')
})

test('at rest the item is its version, and it opens Settings', () => {
  const told: KeeperTold = { ...NOTHING_TOLD, used, looking: false }
  expect(keeperItem(told)).toEqual({
    words: 'localixd 0.8.0',
    said: 'localixd 0.8.0, kept up to date by Localix Code: open Settings',
    tone: 'quiet',
  })
  const own = { ...told, used: { ...used, version: null, from: 'from your PATH' } }
  expect(keeperItem(own)?.words).toBe('localixd')
})

test('an install at work shows with the working ring, before any copy is found', () => {
  const told: KeeperTold = { ...NOTHING_TOLD, installing: '0.8.1' }
  expect(keeperItem(told)).toEqual({
    words: 'Installing localixd 0.8.1…',
    said: 'localixd 0.8.1 is being installed: open Settings',
    tone: 'busy',
  })
  expect(keeperTitle(told)).toBe('Installing localixd 0.8.1…')
})

test('an update that failed keeps the version and waits on the person', () => {
  const failed = 'localixd 0.8.1 could not be installed: the signature is not the release key’s'
  const item = keeperItem({ ...NOTHING_TOLD, used, failed, looking: false })
  expect(item?.tone).toBe('warn')
  expect(item?.words).toBe('localixd 0.8.0')
  expect(item?.said).toBe(`${failed}: open Settings`)
})

test('an update asked for says what it came to', () => {
  expect(updatedWords({ installed: '0.8.1' })).toBe('localixd 0.8.1 installed: new chats use it.')
  expect(updatedWords({ newest: '0.8.0' })).toBe('localixd 0.8.0 is the newest.')
  expect(updatedWords({ failed: 'no newer localixd could be looked for' })).toBe(
    'no newer localixd could be looked for',
  )
  expect(updatedWords({ notKept: true })).toBe(
    'No copy Localix Code installed is here to update: it updates only its own.',
  )
})
