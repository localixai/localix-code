/**
 * The plugin's pure parts: notes read from what Obsidian drags, the settings and the saved chat
 * read back, the mark put into an icon's box, and the keys that are Obsidian's and not the chat's.
 */
import { expect, test } from 'bun:test'

import { isCommand } from '../src/page/keys.ts'
import { droppedPaths } from '../src/plugin/dropped.ts'
import { iconOf } from '../src/plugin/mark.ts'
import { lightSaved } from '../src/plugin/saved.ts'
import { readSettings } from '../src/plugin/settings.ts'

test('notes dragged from Obsidian are read from its links, other text is none', () => {
  const note = 'obsidian://open?vault=v&file=Projects%2FGarden%20app'
  expect(droppedPaths(`${note}\nobsidian://open?vault=v&file=a%26b.png`)).toEqual([
    'Projects/Garden app',
    'a&b.png',
  ])
  expect(droppedPaths('see obsidian://open?file=x')).toEqual([])
  expect(droppedPaths('obsidian://open?vault=v')).toEqual([])
})

test('a setting kept badly is left at its default', () => {
  expect(readSettings(null)).toEqual({ daemonPath: '' })
  expect(readSettings({ daemonPath: 7 })).toEqual({ daemonPath: '' })
  expect(readSettings({ daemonPath: '/opt/localixd' })).toEqual({ daemonPath: '/opt/localixd' })
})

test('a saved chat keeps its words and chips, and leaves its pictures out of the workspace', () => {
  const route = { kind: 'home' }
  const ref = { kind: 'ref', ref: { kind: 'file', path: '/v/a.md', lines: null } }
  const saved = {
    route,
    drafts: { new: { text: 'hi', parts: [ref, { kind: 'image', data: 'x' }] } },
  }
  expect(lightSaved(saved)).toEqual({ route, drafts: { new: { text: 'hi', parts: [ref] } } })
  expect(lightSaved(null)).toBeNull()
})

test('the mark fills the box Obsidian draws an icon in', () => {
  expect(iconOf('<svg viewBox="10 20 200 200" width="24"><path d="M0 0"/></svg>')).toBe(
    '<g fill="currentColor" transform="scale(0.5) translate(-10 -20)"><path d="M0 0"/></g>',
  )
})

const key = (name: string, held: Partial<Parameters<typeof isCommand>[0]> = {}) => ({
  key: name,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  isComposing: false,
  defaultPrevented: false,
  ...held,
})

test('a command’s keys go on to Obsidian; typing, editing and what the chat took stay', () => {
  expect(isCommand(key('p', { metaKey: true }))).toBe(true)
  expect(isCommand(key('F6'))).toBe(true)
  for (const stays of [
    key('p'),
    key('@', { altKey: true }),
    key('c', { metaKey: true }),
    key('ArrowLeft', { metaKey: true }),
    key('Enter', { metaKey: true }),
    key('p', { metaKey: true, defaultPrevented: true }),
    key('p', { metaKey: true, isComposing: true }),
  ])
    expect(isCommand(stays)).toBe(false)
})
