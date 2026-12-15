/** An install of a server on this phone told in one line: its step, its words, how far it is. */
import { expect, test } from 'bun:test'

import { POWER_SHOWN, headOf, lineOf } from '../src/servers/server-words.ts'
import type {
  PhoneJob as Job,
  PhoneServer as LocalServer,
  PhoneStep as Step,
} from '@localix-code/contracts'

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

test('a failed install names the step that stopped it and the steps done; why stands once, under it', () => {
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
    said: 'Stopped here',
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

test('an install whose first step has not begun reads as that step on its way, never ready', () => {
  const line = lineOf(job([step('Ubuntu', 'waiting'), step('System tools', 'waiting')], 0), false)
  expect(line.title).toBe('Ubuntu')
  expect(line.state).toBe('running')
})

test('a head over the install line says Installing alone: the share is on the line under it', () => {
  const server = {
    phase: 'installing',
    job: job([step('Ubuntu', 'running')], 0.42),
  } as unknown as LocalServer
  expect(headOf(server, true)).toBe('Installing')
  expect(headOf(server, false)).toBe('Installing 42%')
})

test('the power row shows only where nothing above it says the same', () => {
  // Installing, the line says so; failed, Retry above it starts the server.
  expect(POWER_SHOWN.installing).toBe(false)
  expect(POWER_SHOWN.failed).toBe(false)
  expect(POWER_SHOWN.running && POWER_SHOWN.stopped).toBe(true)
})
