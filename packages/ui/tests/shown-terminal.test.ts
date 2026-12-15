/**
 * Which terminal the workspace's centre shows: the one its front tab names, none when no tab
 * wants one, and a new terminal left alone while it opens, so New Terminal beside a shown one
 * keeps both.
 */
import { expect, test } from 'bun:test'

import { terminalAsk } from '../src/workspace/shown-terminal.ts'

const running = (id: string | null) => ({ id, opening: false })

test('the front tab’s terminal is shown, and none when no tab wants one', () => {
  expect(terminalAsk('a', running(null))).toBe('show')
  expect(terminalAsk('b', running('a'))).toBe('show')
  expect(terminalAsk('a', running('a'))).toBeNull()
  expect(terminalAsk(null, running('a'))).toBe('hide')
  expect(terminalAsk(null, running(null))).toBeNull()
})

test('a terminal opening beside a shown one is not let go for the tab in front', () => {
  expect(terminalAsk('a', { id: null, opening: true })).toBeNull()
  expect(terminalAsk(null, { id: null, opening: true })).toBeNull()
})

test('the first running frame of a new shell belongs to the tab being added', () => {
  const incoming = { id: 'new', opening: false, adding: true }
  expect(terminalAsk(null, incoming)).toBeNull()
  expect(terminalAsk('older', incoming)).toBeNull()
})
