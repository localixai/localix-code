/**
 * Obsidian's theme under the chat's tokens: every token falls back from a variable of Obsidian's
 * (or from another token), so no theme leaves the chat with a colour of its own, and the frame is
 * given every variable the sheet names.
 */
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const sheet = readFileSync(join(import.meta.dir, '..', 'src', 'page', 'theme.css'), 'utf8')
const VARIABLE = /var\(\s*(--(?!lx-)[\w-]+)/g

test('each token is taken from the theme, never a bare value first', () => {
  const tokens = sheet.split('\n').filter((line) => /^\s*--lx-/.test(line))
  expect(tokens.length).toBeGreaterThan(30)
  expect(tokens.filter((line) => !/^\s*--lx-[\w-]+: var\(--/.test(line))).toEqual([])
})

test('the sheet names the grounds, the ink and the faces of Obsidian', () => {
  const named = new Set(Array.from(sheet.matchAll(VARIABLE), ([, name]) => name))
  for (const name of [
    '--background-primary',
    '--background-secondary',
    '--text-normal',
    '--text-muted',
    '--font-interface',
    '--font-monospace',
  ])
    expect(named.has(name)).toBe(true)
})
