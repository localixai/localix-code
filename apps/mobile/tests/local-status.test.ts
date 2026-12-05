/** An install of a server on this phone told in one line: its step, its words, how far it is. */
import { expect, test } from 'bun:test'

import { lineOf } from '../src/local-status.ts'
import type { Job, Step } from '../src/local-wire.ts'

const step = (label: string, state: Step['state'], more: Partial<Step> = {}): Step => ({
  step: 'tools',
  agent: null,
  label,
  state,
  done: null,
  detail: null,
  why: null,
  ...more,
})

const job = (steps: readonly Step[], share: number): Job => ({ steps, share })

test('an install under way is one line: the running step, what it does, and the share', () => {
  const line = lineOf(
    job(
      [
        step('Ubuntu', 'done'),
        step('System', 'running', { detail: 'apt' }),
        step('Node', 'waiting'),
      ],
      0.42,
    ),
    false,
  )
  expect(line).toEqual({
    state: 'running',
    title: 'System',
    said: 'apt',
    done: 1,
    total: 3,
    end: '42%',
  })
})

test('a failed install names the step that stopped it, why, and the steps done of all', () => {
  const line = lineOf(
    job(
      [
        step('Ubuntu', 'done'),
        step('System', 'failed', { why: 'no network' }),
        step('Node', 'waiting'),
      ],
      0.3,
    ),
    true,
  )
  expect(line).toEqual({
    state: 'failed',
    title: 'System',
    said: 'no network',
    done: 1,
    total: 3,
    end: '1/3',
  })
})

test('an install with nothing running reads ready', () => {
  const line = lineOf(job([step('Ubuntu', 'done')], 1), false)
  expect(line.title).toBe('Ready')
  expect(line.state).toBe('done')
})
