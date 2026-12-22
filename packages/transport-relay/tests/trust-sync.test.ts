/**
 * A log caught up from the relay's pages (`trust/sync.ts`): taken only whole and only as the
 * pages' own continuation; a gap, a page past its head, `more` without progress, an early end,
 * another log, a shorter one, or a head a page named that the log does not keep when it gets
 * there are refused.
 */
import { expect, test } from 'bun:test'

import { webCrypto as engine } from '../src/browser/webcrypto.ts'
import type { Head } from '../src/trust/log.ts'
import { Log, NO_HEAD } from '../src/trust/log.ts'
import type { Page } from '../src/trust/page.ts'
import { acceptPage, catchUp, nextAfter } from '../src/trust/sync.ts'
import { device, genesisOf, next } from './support/forge.ts'

const a = await device('01', '11', 'mac')
const peers = await Promise.all(
  ['02', '03', '04', '05'].map((byte, at) => device(byte, `1${at + 2}`, `box${at}`)),
)
let grown = await Log.of(engine, [await genesisOf(a)])
for (const peer of peers) {
  grown = await grown.append(
    engine,
    await next(grown, a.key, a.id, { kind: 'add_device', record: peer.record }),
  )
}
const full = grown
const all = full.entries
const headAt = (seq: number): Head => ({
  log: full.head.log,
  seq: BigInt(seq),
  head: full.hashAt(BigInt(seq)) ?? '',
})
const page = (from: number, to: number, said: Head, more: boolean): Page => ({
  head: said,
  entries: all.slice(from, to),
  more,
})

const why = (step: Promise<unknown>) =>
  step.then(
    () => 'taken',
    (error: unknown) => (error instanceof Error ? error.message.split(':')[0] : String(error)),
  )

test('two pages take the whole log, the next asked after the last entry checked', async () => {
  let catching = catchUp(Log.empty)
  catching = await acceptPage(engine, catching, page(0, 2, full.head, true))
  expect(nextAfter(catching)).toBe(2n)
  catching = await acceptPage(engine, catching, page(2, 5, full.head, false))
  expect(catching.done).toBe(true)
  expect(catching.candidate.head).toEqual(full.head)
  expect(await why(acceptPage(engine, catching, page(5, 5, full.head, false)))).toBe('bad_page')
})

test('an account with no log yet: its empty page is the whole of it, and no fork', async () => {
  const empty: Page = { head: NO_HEAD, entries: [], more: false }
  const catching = await acceptPage(engine, catchUp(Log.empty), empty)
  expect(catching.done).toBe(true)
  expect(catching.candidate.head).toEqual(NO_HEAD)
  // A head that names no log but is not the empty one's is still another history.
  const lied: Page = { ...empty, head: { ...NO_HEAD, head: 'ff'.repeat(32) } }
  expect(await why(acceptPage(engine, catchUp(Log.empty), lied))).toBe('a conflict')
})

test('a log that grew between pages: the earlier head still holds when reached', async () => {
  let catching = await acceptPage(engine, catchUp(Log.empty), page(0, 2, headAt(3), true))
  catching = await acceptPage(engine, catching, page(2, 5, full.head, false))
  expect(catching.candidate.head).toEqual(full.head)
  const lied = { ...headAt(3), head: headAt(4).head }
  const early = await acceptPage(engine, catchUp(Log.empty), page(0, 2, lied, true))
  expect(await why(acceptPage(engine, early, page(2, 5, full.head, false)))).toBe('a conflict')
})

test('a gap, a page past its head, more without progress and an early end are bad pages', async () => {
  const start = catchUp(Log.empty)
  expect(await why(acceptPage(engine, start, page(1, 3, full.head, true)))).toBe('bad_page')
  expect(await why(acceptPage(engine, start, page(0, 4, headAt(3), true)))).toBe('bad_page')
  expect(await why(acceptPage(engine, start, page(0, 0, full.head, true)))).toBe('bad_page')
  expect(await why(acceptPage(engine, start, page(0, 3, full.head, false)))).toBe('bad_page')
  expect(await why(acceptPage(engine, start, page(0, 3, headAt(3), true)))).toBe('bad_page')
})

test('a shorter log, another log id and a wrong end hash are conflicts', async () => {
  const kept = catchUp(await Log.of(engine, all.slice(0, 3)))
  expect(await why(acceptPage(engine, kept, page(3, 3, headAt(2), false)))).toBe('a conflict')
  const other = { ...full.head, log: '0b'.repeat(16) }
  expect(await why(acceptPage(engine, kept, page(3, 5, other, false)))).toBe('a conflict')
  expect(await why(acceptPage(engine, catchUp(Log.empty), page(0, 5, other, false)))).toBe(
    'a conflict',
  )
  // The same place under another hash, with no entry sent: a fork, though nothing new came.
  const forked = { ...headAt(3), head: headAt(2).head }
  expect(await why(acceptPage(engine, kept, page(3, 3, forked, false)))).toBe('a conflict')
  const wrongEnd = { ...full.head, head: headAt(2).head }
  expect(await why(acceptPage(engine, kept, page(3, 5, wrongEnd, false)))).toBe('a conflict')
})
