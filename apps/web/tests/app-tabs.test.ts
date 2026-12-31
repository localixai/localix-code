/** The apps of a chat by their names: a program that holds one works in that one, or in none. */
import { expect, test } from 'bun:test'

import { Reads } from '@localix-code/hands'

import type { AppUnder } from '../src/host/spot/app-known.ts'
import { AppTabs } from '../src/host/spot/app-tabs.ts'

const app = (name: string, desk: number): AppUnder => ({ name, desk, settings: false })

test('an app that is gone is not the one that is there now', () => {
  let apps = [app('Safari', 1), app('Mail', 2)]
  const reads = new Reads()
  const tabs = new AppTabs(() => apps, reads)
  expect(tabs.under({ key: 'Safari' }).desk).toBe(1)
  // A link in a letter has brought Safari where Mail was.
  reads.known.set('Mail', { seen: null, issued: '7', lies: { x: 1, y: 1, scale: 1 } })
  tabs.of({ key: 'Mail' }).edge = 'bottom'
  apps = [app('Safari', 2)]
  tabs.renamed('Mail', 'Safari')
  expect(() => tabs.under({ key: 'Mail' })).toThrow(
    "Mail is no longer open in this chat: open('Mail')",
  )
  expect(tabs.under({ key: 'system' }).desk).toBe(2)
  // The way there and the refs are known still, and not how the window of Mail looked.
  expect(tabs.of({ key: 'Safari' }).edge).toBe('bottom')
  expect(reads.known.get('Safari')).toEqual({ seen: null, issued: '7', lies: null })
  apps = []
  expect(() => tabs.under({ key: 'system' })).toThrow('no app is open in this chat now')
})
