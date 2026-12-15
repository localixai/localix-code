/**
 * Whatever order the daemon's word about the tasks arrives in (notes of changes, notes of
 * deletions, a list's page read before some of them), the view ends with each task as its last
 * word left it, and a task deleted never comes back (TERM-118 E6.2).
 */
import { describe, expect, test } from 'bun:test'
import * as fc from 'fast-check'

import { Driver } from './support/driver.ts'
import { changed, cursor, deleted, entry, follow, gone, tasks } from './support/work.ts'

/** One task's history: revisions 1..last, then deleted at last + 1 or not. */
const history = fc.record({ last: fc.integer({ min: 1, max: 5 }), deleted: fc.boolean() })

type Word = { readonly id: string; readonly revision: number; readonly gone: boolean }

function wordsOf(histories: readonly { last: number; deleted: boolean }[]): Word[] {
  return histories.flatMap((one, at) => {
    const id = `t${at}`
    const changes = Array.from({ length: one.last }, (_, n) => ({
      id,
      revision: n + 1,
      gone: false,
    }))
    return one.deleted ? [...changes, { id, revision: one.last + 1, gone: true }] : changes
  })
}

describe('the tasks', () => {
  test('end as each task’s last word left it, in any order', () => {
    fc.assert(
      fc.property(
        fc.array(history, { minLength: 1, maxLength: 6 }).chain((histories) =>
          fc.tuple(
            fc.constant(histories),
            fc.shuffledSubarray(wordsOf(histories), {
              minLength: wordsOf(histories).length,
            }),
          ),
        ),
        fc.integer({ min: 0, max: 40 }),
        ([histories, order], pageAt) => {
          const driver = new Driver().ready()
          follow(driver)
          const page = driver.last('_ai.localix/work/list')
          // The page was read at some point: it holds each task's revision 1 if not deleted yet.
          const onPage = histories.map((_, at) => entry(`t${at}`, 1))
          order.forEach((word, n) => {
            if (n === pageAt) answerPage(driver, page?.id, onPage)
            if (word.gone) deleted(driver, gone(word.id, word.revision), n + 10)
            else changed(driver, entry(word.id, word.revision), n + 10)
          })
          if (pageAt >= order.length) answerPage(driver, page?.id, onPage)
          const expected = Object.fromEntries(
            histories.flatMap((one, at) => (one.deleted ? [] : [[`t${at}`, one.last]])),
          )
          const held = Object.fromEntries(
            Object.values(tasks(driver).byId).map((task) => [task.id, task.revision]),
          )
          expect(held).toEqual(expected)
        },
      ),
      { numRuns: 300 },
    )
  })
})

function answerPage(driver: Driver, id: unknown, work: readonly object[]): void {
  driver.line({
    jsonrpc: '2.0',
    id,
    result: { projectId: 'proj-shop', doingLimit: 1, work, cursor: cursor(1) },
  })
}
