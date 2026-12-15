/**
 * The tips over the composer: which the chat may say, in what order, and which comes next.
 */
import { expect, test } from 'bun:test'

import type { CommandView } from '@localix-code/contracts'

import { pickTip, tipPool } from '../src/lib/tips.ts'

const command = (name: string, description: string): CommandView => ({
  name,
  description,
  hint: null,
  skill: false,
})

test('the agent’s commands come between the chat’s own tips, each with words to try', () => {
  const pool = tipPool({
    commands: [command('review', 'Review the changes.')],
    enterSends: true,
    agent: true,
  })
  expect(pool[1]).toEqual({
    id: 'command:review',
    text: '/review: Review the changes.',
    insert: '/review ',
  })
  expect(pool.filter((tip) => tip.insert === null).length).toBe(pool.length - 1)
})

test('a command with nothing to say of itself is no tip', () => {
  const pool = tipPool({ commands: [command('blank', '  ')], enterSends: true, agent: true })
  expect(pool.some((tip) => tip.id === 'command:blank')).toBe(false)
})

const ids = (enterSends: boolean) =>
  tipPool({ commands: [], enterSends, agent: true }).map((tip) => tip.id)

test('the new-line key is told only where Enter sends', () => {
  expect(ids(true)).toContain('line')
  expect(ids(false)).not.toContain('line')
})

test('under a finger there is no file to drop and no Shift key: neither is told', () => {
  const pool = tipPool({ commands: [], enterSends: true, agent: true, touch: true })
  expect(pool.map((tip) => tip.id)).toEqual(['queue', 'implicit'])
})

test('the placeholder’s own words, @ and /, are not repeated as tips', () => {
  const pool = tipPool({ commands: [], enterSends: true, agent: true })
  expect(pool.some((tip) => /Type [@/]/.test(tip.text))).toBe(false)
})

test('the next tip is the least seen, never the one on screen', () => {
  const pool = tipPool({ commands: [command('review', 'Review.')], enterSends: true, agent: true })
  const first = pool[0] ?? null
  expect(pickTip(pool, new Map(), null)).toBe(first)
  expect(pickTip(pool, new Map(), first?.id ?? null)).toBe(pool[1] ?? null)
  const seen = new Map(pool.map((tip) => [tip.id, tip === pool[2] ? 0 : 3]))
  expect(pickTip(pool, seen, null)).toBe(pool[2] ?? null)
})

test('an empty pool, or one tip already on screen, has nothing next', () => {
  expect(pickTip([], new Map(), null)).toBeNull()
  const one = [{ id: 'a', text: 'A.', insert: null }]
  expect(pickTip(one, new Map(), 'a')).toBeNull()
})

test('a chat with no agent to work is not told its message waits its turn', () => {
  const pool = tipPool({ commands: [], enterSends: true, agent: false })
  expect(pool.map((tip) => tip.id)).not.toContain('queue')
  expect(pool.length).toBeGreaterThan(0)
})
