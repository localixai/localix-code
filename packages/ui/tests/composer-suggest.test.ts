/**
 * The suggest list's pure parts: which letters of a name the query matched, the page keys, and
 * the leading `/command` the field paints.
 */
import { expect, test } from 'bun:test'

import type { CommandView } from '@localix-code/contracts'

import { matchMarks } from '../src/composer/match-marks.ts'
import { popupStep, VISIBLE_ROWS } from '../src/composer/popup-keys.ts'
import { slashToken } from '../src/lib/composer-text.ts'

const hits = (name: string, query: string): string =>
  matchMarks(name, query)
    .map((part) => (part.hit ? `[${part.text}]` : part.text))
    .join('')

test('a query that is one run in the name is marked there, at a word start first', () => {
  expect(hits('retry.ts', 'ret')).toBe('[ret]ry.ts')
  expect(hits('src/retry.ts', 'ret')).toBe('src/[ret]ry.ts')
  expect(hits('pretty-retry', 'ret')).toBe('pretty-[ret]ry')
  expect(hits('Pretty', 'RET')).toBe('P[ret]ty')
})

test('otherwise the letters in order are marked; no match marks nothing', () => {
  expect(hits('RetryPolicyPanel.tsx', 'rpp')).toBe('[R]etry[P]olicy[P]anel.tsx')
  expect(hits('queue.ts', 'zz')).toBe('queue.ts')
  expect(matchMarks('a', '')).toEqual([{ text: 'a', hit: false }])
  expect(matchMarks('', 'a')).toEqual([])
})

const press = (key: string) => ({ key, shift: false, other: false })

test('PageDown and PageUp move a page less a row and stop at the ends', () => {
  const page = VISIBLE_ROWS - 1
  expect(popupStep(press('PageDown'), 0, 40)).toEqual({ type: 'move', active: page })
  expect(popupStep(press('PageDown'), 35, 40)).toEqual({ type: 'move', active: 39 })
  expect(popupStep(press('PageUp'), 3, 40)).toEqual({ type: 'move', active: 0 })
})

const COMMANDS: readonly CommandView[] = [
  { name: 'review', description: '', hint: null, skill: false },
]

test('only a leading command the agent offers is painted', () => {
  expect(slashToken('/review now', COMMANDS)).toEqual({ start: 0, end: 7 })
  expect(slashToken('  /review', COMMANDS)).toEqual({ start: 2, end: 9 })
  expect(slashToken('/revie', COMMANDS)).toBeNull()
  expect(slashToken('see /review', COMMANDS)).toBeNull()
  expect(slashToken('', COMMANDS)).toBeNull()
})

test('a letter whose small form is longer shifts no mark after it', () => {
  expect(matchMarks('İzmir cart', 'cart')).toEqual([
    { text: 'İzmir ', hit: false },
    { text: 'cart', hit: true },
  ])
})
