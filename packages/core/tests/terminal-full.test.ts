/**
 * A shell localixd would not open says why in words a person acts on, never the wire's "Internal
 * error": past the terminals that may run at once (`-32015`), how many run and to close one; any
 * other refusal that carries its reason (`data.reason`, as an older daemon gives the same limit),
 * that reason; only one with none, the error's own message.
 */
import { expect, test } from 'bun:test'

import { MAIN_PANE, shownIn } from '@localix-code/contracts'

import { Driver } from './support/driver.ts'

/** Why a new shell failed, when localixd answered its open with `code`, `message` and `data`. */
function failedWith(code: number, message: string, data?: object): string | null {
  const driver = new Driver().ready()
  driver.intent({ type: 'term.new', cwd: '/Users/ana/shop', cols: 44, rows: 20 })
  driver.fail('_ai.localix/terminals/open', code, message, data)
  const state = shownIn(driver.view.terminals, MAIN_PANE)?.state
  return state?.at === 'failed' ? state.why : null
}

test('past the terminals that may run, it says how many run and to close one', () => {
  const data = { most: 16, reason: 'at most 16 terminals may run at once: close one' }
  expect(failedWith(-32015, 'as many terminals run as may run at once', data)).toBe(
    '16 terminals are running, as many as this computer allows. Close one, then try again.',
  )
})

test('an older daemon’s internal error says the reason it carries', () => {
  const data = { reason: 'at most 16 terminals are open at once: close one' }
  expect(failedWith(-32603, 'Internal error', data)).toBe(
    'At most 16 terminals are open at once: close one',
  )
})

test('a refusal with no reason says its message', () => {
  expect(failedWith(-32603, 'Internal error')).toBe('Internal error')
})
