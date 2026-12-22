/**
 * The core's properties (S11): for any run of wire lines, answers, process ends and intents, the
 * ops it posted to every page, applied in order to the empty state, are its own view state; and
 * a page that opened midway, from its snapshot and the ops after it, has the same state. The
 * queue keeps the order prompts were sent in, and a closed page never ends a turn (S22). A step
 * that leaves the sessions' work alone (`refreshWork`) is one that had nothing of it to change.
 */
import { describe, expect, test } from 'bun:test'

import type { ViewOp, ViewState } from '@localix-code/contracts'
import { promptKey } from '@localix-code/contracts'
import { applyAll } from '@localix-code/view'
import * as fc from 'fast-check'

import type { CoreState } from '../src/client.ts'
import { begin } from '../src/tx.ts'
import { refreshWork } from '../src/work.ts'
import type { Command } from './support/commands.ts'
import { command, run } from './support/commands.ts'
import { Driver, must, plain, SID, VIEW } from './support/driver.ts'
import { IDLE, pageResult } from './support/fixtures.ts'

const START: readonly Command[] = [{ host: 'spawned' }, { answer: 0, fail: false }]

function opened(): Driver {
  const driver = new Driver().ready()
  driver.intent({ type: 'session.open', id: SID })
  driver.answer('session/resume', pageResult([]))
  return driver
}

function prompt(driver: Driver, key: string): void {
  const parts = [{ kind: 'text' as const, text: key }]
  driver.intent({ type: 'prompt', session: SID, key: must(promptKey(key)), parts })
}

describe('core', () => {
  test('snapshot + ops = the core view, for every page (S11)', () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.array(command, { minLength: 10, maxLength: 80 }),
        (fresh, commands) => {
          const driver = fresh ? new Driver() : opened()
          for (const each of [...(fresh ? START : []), ...commands]) run(driver, each)
          expect(driver.replayed()).toEqual(driver.view)
          const snapshotAt = driver.effects.findLastIndex(
            (effect) => 'message' in effect && effect.view === VIEW && 'ops' in effect.message,
          )
          if (snapshotAt === -1) return
          const snapshot = driver.effects[snapshotAt]
          const first =
            snapshot && 'message' in snapshot && 'ops' in snapshot.message
              ? snapshot.message.ops[0]
              : undefined
          const later = driver.effects
            .slice(snapshotAt + 1)
            .flatMap((effect) =>
              'message' in effect && effect.view === null && 'ops' in effect.message
                ? [...effect.message.ops]
                : [],
            )
          const base: ViewState | null = first && 'state' in first ? first.state : null
          if (base) expect(applyAll(base, later)).toEqual(driver.view)
        },
      ),
      { numRuns: 300 },
    )
  })
})

/** What a core that refreshes the work at the end of every step would post after this one. */
function owed(state: CoreState, now: number): readonly ViewOp[] {
  const tx = begin(state, now)
  tx.workDirty = true
  refreshWork(tx)
  return tx.ops
}

describe('the work left alone', () => {
  // Refreshing after every step posts nothing more, from the first step on: so the state and the
  // ops of the two cores are the same after any run.
  test('the state and the ops are those of a core that refreshes it every step', () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.array(command, { minLength: 10, maxLength: 80 }),
        (fresh, commands) => {
          const driver = fresh ? new Driver() : opened()
          expect(owed(driver.state, driver.now)).toEqual([])
          for (const each of [...(fresh ? START : []), ...commands]) {
            run(driver, each)
            expect(owed(driver.state, driver.now)).toEqual([])
          }
        },
      ),
      { numRuns: 300 },
    )
  })
})

describe('the queue and S22', () => {
  test('queued prompts are sent in the order they were queued, one per ended turn', () => {
    const action = fc.oneof(
      fc.constant('prompt' as const),
      fc.constant('idle' as const),
      fc.nat({ max: 5 }),
    )
    fc.assert(
      fc.property(fc.array(action, { maxLength: 40 }), (actions) => {
        const driver = opened()
        const model = { queue: [] as string[], sent: [] as string[], busy: false }
        const send = (key: string) => {
          model.sent.push(key)
          model.busy = true
        }
        actions.forEach((each, index) => {
          if (each === 'prompt') {
            const key = `p${index}`
            prompt(driver, key)
            if (model.busy) model.queue.push(key)
            else send(key)
          } else if (each === 'idle') {
            driver.line(IDLE())
            model.busy = false
            const next = model.queue.shift()
            if (next !== undefined) send(next)
          } else {
            const key = model.queue[each % Math.max(1, model.queue.length)]
            if (key === undefined) return
            driver.intent({ type: 'queue.remove', session: SID, key: must(promptKey(key)) })
            model.queue = model.queue.filter((queued) => queued !== key)
          }
        })
        const sent = driver
          .sent()
          .flatMap((message) =>
            message.method === 'session/prompt' ? [String(message.params?.['idempotencyKey'])] : [],
          )
        expect(sent).toEqual(model.sent)
        expect(plain(driver.view.open[SID]?.queue.map((queued) => queued.key))).toEqual(model.queue)
      }),
    )
  })

  test('S22: closing a page never sends a cancel or a close', () => {
    fc.assert(
      fc.property(fc.array(command, { minLength: 10, maxLength: 60 }), (commands) => {
        const driver = opened()
        for (const each of commands) run(driver, each)
        const before = driver.sent().length
        driver.event({ kind: 'view.closed', view: VIEW, returns: true })
        expect(driver.sent().length).toBe(before)
        expect(driver.sent().some((message) => message.method === 'session/close')).toBe(false)
      }),
    )
  })
})
