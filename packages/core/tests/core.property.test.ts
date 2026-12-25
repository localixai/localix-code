/**
 * The core's properties (S11): for any run of wire lines, answers, process ends and intents, the
 * ops it posted to every page, applied in order to the empty state, are its own view state; and
 * a page that opened midway, from its snapshot and the ops after it, has the same state. Against
 * localixd's queue, whatever drops in between, a prompt is sent once, waits, or is back with the
 * person; and a closed page never ends a turn (S22). A step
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
import { DaemonQueue } from './support/daemon-queue.ts'
import { Driver, must, SID, VIEW } from './support/driver.ts'
import { pageResult } from './support/fixtures.ts'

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

const waiting = (driver: Driver) =>
  (driver.view.open[SID]?.queue ?? []).map(({ key }) => String(key))

/** What a person asks of one prompt of the queue. */
type Ask = 'remove' | 'edit' | 'now'
type Move = string | { readonly on: number; readonly ask: Ask }

/** What happens to the chat and to its connection, by its name; any other is how a turn ends. */
const MOVES: Readonly<Record<string, (driver: Driver, daemon: DaemonQueue) => unknown>> = {
  answers: (_driver, daemon) => daemon.run(),
  stop: (driver) => driver.intent({ type: 'cancel', session: SID }),
  resume: (driver) => driver.intent({ type: 'queue.resume', session: SID }),
  drop: (_driver, daemon) => daemon.drop(),
  lost: (_driver, daemon) => daemon.run(true).drop(),
  behind: (_driver, daemon) => daemon.run(true).drop('behind'),
  restart: (_driver, daemon) => daemon.run(true).drop('restarted'),
  down: (_driver, daemon) => daemon.down(),
  up: (_driver, daemon) => daemon.up(),
}

/** Does one move; the key of a prompt the person took out for good, else null. */
function act(driver: Driver, daemon: DaemonQueue, each: Move, fresh: string): string | null {
  if (each === 'write') prompt(driver, fresh)
  else if (typeof each === 'string') {
    const move = MOVES[each]
    if (move) move(driver, daemon)
    else daemon.run().idle(each)
  } else {
    const rows = waiting(driver)
    const key = rows[each.on % Math.max(1, rows.length)]
    if (key === undefined) return null
    driver.intent({ type: `queue.${each.ask}`, session: SID, key: must(promptKey(key)) })
    return each.ask === 'remove' ? key : null
  }
  return null
}

describe('the queue and S22', () => {
  /** What a person and the world do to a chat with a queue. */
  const move: fc.Arbitrary<Move> = fc.oneof(
    { weight: 5, arbitrary: fc.constant('write' as const) },
    { weight: 6, arbitrary: fc.constant('answers' as const) },
    { weight: 4, arbitrary: fc.constantFrom('end_turn', 'end_turn', 'cancelled', 'error') },
    { weight: 2, arbitrary: fc.constantFrom('stop' as const, 'resume' as const) },
    { weight: 1, arbitrary: fc.constantFrom('drop', 'lost', 'behind', 'restart') },
    { weight: 2, arbitrary: fc.constantFrom('down', 'up') },
    {
      weight: 4,
      arbitrary: fc.record({ on: fc.nat(), ask: fc.constantFrom<Ask>('remove', 'edit', 'now') }),
    },
  )

  test('every prompt written is sent once, or waits, or is back with the person: never two, never none', () => {
    fc.assert(
      fc.property(fc.array(move, { maxLength: 60 }), (moves) => {
        const driver = opened()
        const daemon = new DaemonQueue(driver)
        const written: string[] = []
        const taken = new Set<string>()
        for (const [index, each] of moves.entries()) {
          if (each === 'write') written.push(`p${index}`)
          const key = act(driver, daemon, each, `p${index}`)
          if (key !== null) taken.add(key)
        }
        daemon.up().run()
        const back = driver.effects.flatMap((effect) =>
          'message' in effect && effect.message.type === 'insert'
            ? effect.message.parts.map((part) => ('text' in part ? part.text : ''))
            : [],
        )
        expect(waiting(driver)).toEqual(daemon.keys)
        expect(new Set(daemon.sent).size).toBe(daemon.sent.length)
        for (const key of written) {
          const places = [
            ...daemon.sent.filter((sent) => sent === key),
            ...waiting(driver).filter((row) => row === key),
            ...back.filter((text) => text === key),
          ]
          if (taken.has(key)) expect(places.length).toBeLessThan(2)
          else expect(places).toHaveLength(1)
        }
        // What the agent was given is in the transcript, once and in its order, and nothing else.
        const shown = (driver.view.open[SID]?.items ?? []).flatMap((item) =>
          'echo' in item ? item.parts.map((part) => ('text' in part ? part.text : '')) : [],
        )
        expect(shown.filter((text) => written.includes(text))).toEqual(daemon.sent)
        expect(driver.replayed()).toEqual(driver.view)
      }),
      { numRuns: 500 },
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
