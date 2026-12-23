/**
 * How every host's link reads a probe call's outcome (`probe-calls.ts`): a read whose document
 * went on, or that found no probe, is made once more after the host's own step (the host puts the
 * probe in again); a call that changes the page is never made twice, its outcome unknown; the
 * page's notices are kept per tab until drained; a reply's `err` fails the call and its `ok` is
 * its value.
 */
import { describe, expect, test } from 'bun:test'

import type { ProbeOutcome } from '../src/probe-calls.ts'
import { Notices, probeAnswer, unknownOutcome } from '../src/probe-calls.ts'

/** A host whose calls come to `outcomes` in turn; how often it was called and stepped. */
function host(...outcomes: ProbeOutcome[]) {
  let calls = 0
  let steps = 0
  return {
    once: async (): Promise<ProbeOutcome> => {
      const outcome = outcomes[calls]
      calls += 1
      if (outcome === undefined) throw new Error('called once too often')
      return outcome
    },
    again: async () => {
      steps += 1
    },
    counts: () => ({ calls, steps }),
  }
}

const failure = (work: Promise<unknown>): Promise<string> =>
  work.then(
    () => 'no error',
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  )

describe("a probe call's outcome", () => {
  test('a reply is its value, and what the page told is kept for its tab', async () => {
    const notices = new Notices<string>()
    const link = host({ reply: { ok: { pressed: 1 }, told: [{ kind: 'toast', text: 'Saved' }] } })
    expect(await probeAnswer('keys', link, (told) => notices.keep('p1', told))).toEqual({
      pressed: 1,
    })
    expect(notices.drain('p2')).toEqual([])
    expect(notices.drain('p1')).toEqual([{ kind: 'toast', text: 'Saved' }])
    expect(notices.drain('p1')).toEqual([])
  })

  test('a lost or probeless read is made once more after the host’s step', async () => {
    const lost = host({ lost: true }, { reply: { ok: 'again' } })
    expect(await probeAnswer('snapshot', lost, () => undefined)).toBe('again')
    expect(lost.counts()).toEqual({ calls: 2, steps: 1 })
    const gone = host({ gone: true }, { gone: true })
    expect(await failure(probeAnswer('read', gone, () => undefined))).toBe(
      'the page has no probe: it went on to another document',
    )
  })

  test('a call that changes the page is never made twice', async () => {
    const act = host({ lost: true })
    expect(await failure(probeAnswer('act', act, () => undefined))).toBe(unknownOutcome('act'))
    expect(act.counts()).toEqual({ calls: 1, steps: 0 })
    const keys = host({ gone: true }, { lost: true })
    expect(await failure(probeAnswer('keys', keys, () => undefined))).toBe(unknownOutcome('keys'))
  })

  test("the probe's err and the host's error fail the call", async () => {
    expect(
      await failure(probeAnswer('act', host({ reply: { err: 'stale' } }), () => undefined)),
    ).toBe('stale')
    expect(await failure(probeAnswer('read', host({ error: 'closed' }), () => undefined))).toBe(
      'closed',
    )
  })

  test('a tab forgotten keeps nothing', () => {
    const notices = new Notices<number>()
    notices.keep(3, [{ kind: 'toast', text: 'x' }])
    notices.forget(3)
    expect(notices.drain(3)).toEqual([])
  })
})
