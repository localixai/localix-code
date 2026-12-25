/**
 * Usage: each harness's plan read from `usage/list` (ok, stale, unavailable, times in ms),
 * `usage/changed` replacing only the harnesses it names; the status bar showing the fullest
 * window of the plan in use and every plan; a turn's tokens from the prompt's answer, summed
 * over the turns seen here, and the context and cost from `usage_update`.
 */
import { describe, expect, test } from 'bun:test'

import { promptKey } from '@localix-code/contracts'

import { Driver, must, plain, SID } from './support/driver.ts'
import { pageResult, update, USAGE_RESULT } from './support/fixtures.ts'

const STALE = {
  harness: 'gemini',
  state: 'ok',
  windows: [{ id: 'daily', label: 'Daily', usedPercent: 100, seenAt: '2026-11-29T11:00:00Z' }],
  stale: true,
  checkedAt: '2026-11-29T11:00:00Z',
  ageMs: 3_600_000,
}

function opened(): Driver {
  const driver = new Driver().ready()
  driver.intent({ type: 'session.open', id: SID })
  driver.answer('session/resume', pageResult([]))
  return driver
}

const status = (driver: Driver) => {
  const last = driver.of('status').at(-1)
  return last && 'status' in last ? last.status : null
}

describe('plan usage', () => {
  test('an answer that does not fit its schema is told as the error it is, not read', () => {
    const driver = new Driver().ready()
    driver.answer('_ai.localix/usage/list', { usage: 'none' })
    expect(driver.view.limits).toEqual([])
    const logged = driver.of('log').map((effect) => ('text' in effect ? effect.text : ''))
    expect(logged.some((text) => text.startsWith('usage could not be read: '))).toBe(true)
  })

  test('usage/list maps each harness: ok, stale, unavailable, times in ms', () => {
    const driver = new Driver().ready()
    driver.answer('_ai.localix/usage/list', { usage: [...USAGE_RESULT.usage, STALE] })
    expect(plain(driver.view.limits)).toEqual([
      {
        harness: 'claude-acp',
        state: 'ok',
        reason: null,
        windows: [
          {
            id: 'five_hour',
            label: '5-hour',
            percent: 42,
            resetsAt: Date.parse('2026-11-29T15:00:00Z'),
            seenAt: null,
          },
          { id: 'weekly', label: 'Weekly', percent: 17.5, resetsAt: null, seenAt: null },
        ],
        checkedAt: Date.parse('2026-11-29T12:00:01Z'),
      },
      {
        harness: 'codex-acp',
        state: 'unavailable',
        reason: 'not-supported',
        windows: [],
        checkedAt: Date.parse('2026-11-29T12:00:06Z'),
      },
      {
        harness: 'gemini',
        state: 'stale',
        reason: null,
        windows: [
          {
            id: 'daily',
            label: 'Daily',
            percent: 100,
            resetsAt: null,
            seenAt: Date.parse('2026-11-29T11:00:00Z'),
          },
        ],
        checkedAt: Date.parse('2026-11-29T11:00:00Z'),
      },
    ])
  })

  test('usage/changed replaces only the harnesses it names', () => {
    const driver = new Driver().ready()
    driver.answer('_ai.localix/usage/list', USAGE_RESULT)
    driver.line({
      jsonrpc: '2.0',
      method: '_ai.localix/usage/changed',
      params: {
        usage: [
          {
            harness: 'claude-acp',
            state: 'ok',
            windows: [{ id: 'five_hour', label: '5-hour', usedPercent: 43 }],
            checkedAt: '2026-11-29T12:00:09Z',
            ageMs: 0,
            stale: false,
          },
        ],
      },
    })
    const plans = plain(driver.view.limits) as { harness: string; windows: { percent: number }[] }[]
    expect(plans.map((plan) => plan.harness).toSorted()).toEqual(['claude-acp', 'codex-acp'])
    expect(
      plans.find((plan) => plan.harness === 'claude-acp')?.windows.map((w) => w.percent),
    ).toEqual([43])
  })
})

/** Usage with two windows equally full, its plan in `state`. */
const plan = (state: string) => ({
  usage: [
    {
      harness: 'claude-acp',
      state,
      windows: [
        { id: 'five_hour', label: '5-hour', usedPercent: 50 },
        { id: 'weekly', label: 'Weekly', usedPercent: 50 },
      ],
      checkedAt: '2026-11-29T12:00:09Z',
      ageMs: 0,
      stale: true,
    },
  ],
})

describe('the status bar', () => {
  test('the status bar shows the fullest window of the open session’s harness, and every plan', () => {
    const driver = opened()
    driver.answer('_ai.localix/usage/list', USAGE_RESULT)
    expect(plain(status(driver))).toMatchObject({
      phase: 'ready',
      limit: {
        harness: 'claude-acp',
        state: 'ok',
        label: '5-hour',
        percent: 42,
        resetsAt: Date.parse('2026-11-29T15:00:00Z'),
      },
    })
    expect(status(driver)?.plans.length).toBe(2)
  })

  test('of windows equally full it shows the first, and none of a plan that is unavailable', () => {
    const driver = opened()
    driver.answer('_ai.localix/usage/list', plan('ok'))
    expect(plain(status(driver)?.limit)).toMatchObject({ state: 'stale', label: '5-hour' })
    driver.line({
      jsonrpc: '2.0',
      method: '_ai.localix/usage/changed',
      params: plan('unavailable'),
    })
    expect(status(driver)?.limit).toBeNull()
  })
})

/** One turn: a prompt, and the turn's end with the agent's count of tokens. */
function turn(driver: Driver, key: string, total: number): void {
  driver.intent({
    type: 'prompt',
    session: SID,
    key: must(promptKey(key)),
    parts: [{ kind: 'text', text: key }],
  })
  const usage = {
    totalTokens: total,
    inputTokens: total - 10,
    outputTokens: 10,
    cachedReadTokens: 5,
  }
  const end = { sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn', usage }
  driver.line(update(end))
}

describe('session usage', () => {
  test('a turn’s end fills the last turn and adds to the turns seen; usage_update keeps them', () => {
    const driver = opened()
    turn(driver, 'k1', 100)
    turn(driver, 'k2', 50)
    driver.line(
      update({
        sessionUpdate: 'usage_update',
        used: 900,
        size: 200000,
        cost: { amount: 0.5, currency: 'USD' },
      }),
    )
    expect(driver.view.open[SID]?.usage).toEqual({
      contextUsed: 900,
      contextSize: 200000,
      cost: { amount: 0.5, currency: 'USD' },
      lastTurn: {
        total: 50,
        input: 40,
        output: 10,
        thought: null,
        cachedRead: 5,
        cachedWrite: null,
      },
      seen: {
        tokens: {
          total: 150,
          input: 130,
          output: 20,
          thought: null,
          cachedRead: 10,
          cachedWrite: null,
        },
        turns: 2,
      },
    })
  })
})
