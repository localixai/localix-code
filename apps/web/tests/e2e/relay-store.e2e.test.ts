/**
 * The page's device and log store in each engine (packages/transport-relay `browser/store.ts`,
 * TERM-118 3.2): two tabs that make keys at once end with the same keys; another account has
 * its own; the keys survive a reload, sign and agree, and never read out; of two commits from one
 * revision only one is written, the other told it is stale; a commit that fails leaves nothing;
 * a request to join is kept whole with its key unextractable, and read as none once deleted or
 * past its deadline.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

import { withRelay } from '../support/relay.ts'

type Seen = { seq: number; revision: number; entries: number } | null

/** One of the store's calls on `page`, by name: what it gave back. */
function call(
  page: Page,
  method: 'keys' | 'grow' | 'seen' | 'request',
  args: readonly (string | number | Record<string, unknown>)[],
): Promise<unknown> {
  return page.evaluate(
    ([name, given]) => {
      const relay = (
        globalThis as unknown as { relayStore: Record<string, (...all: unknown[]) => unknown> }
      ).relayStore
      return relay[name]?.(...given)
    },
    [method, args] as const,
  )
}

const keys = (page: Page, account: string) =>
  call(page, 'keys', [account]) as Promise<Record<string, unknown>>
/** A commit of `count` entries from revision `expected` up to `seq`, as `[expected, count, seq]`. */
const grow = (
  page: Page,
  account: string,
  [expected, count, seq]: readonly [number, number, number],
) => call(page, 'grow', [account, expected, count, seq]) as Promise<string>
const seen = (page: Page, account: string) => call(page, 'seen', [account]) as Promise<Seen>

test('two tabs making keys at once keep one pair; another account keeps its own', async ({
  context,
}) => {
  const [one, two] = [await context.newPage(), await context.newPage()]
  await Promise.all([withRelay(one), withRelay(two)])
  const [a, b] = await Promise.all([keys(one, 'acct-1'), keys(two, 'acct-1')])
  expect(a).toEqual(b)
  const other = await keys(one, 'acct-2')
  expect(other['signing']).not.toEqual(a['signing'])
  expect(other['agreement']).not.toEqual(a['agreement'])
})

test('the keys survive a reload, sign and agree, and never read out', async ({ page }) => {
  await withRelay(page)
  const made = await keys(page, 'acct-r')
  await page.reload()
  await withRelay(page)
  const kept = await keys(page, 'acct-r')
  expect(made).toMatchObject({ signs: true, agrees: true, readable: false, extractable: false })
  expect(kept).toEqual(made)
})

test('of two commits from one revision one is written; a failed commit leaves nothing', async ({
  page,
}) => {
  await withRelay(page)
  await keys(page, 'acct-c')
  const [first, second] = await Promise.all([
    grow(page, 'acct-c', [0, 2, 2]),
    grow(page, 'acct-c', [0, 3, 3]),
  ])
  expect([first, second].toSorted((x, y) => x.localeCompare(y))).toEqual(['committed', 'stale'])
  const after = await seen(page, 'acct-c')
  expect(after?.revision).toBe(1)
  expect(after?.entries).toBe(after?.seq)
  const broken = await grow(page, 'acct-c', [1, 2, 9])
  expect(broken).toContain('storage_error')
  expect(await seen(page, 'acct-c')).toEqual(after)
})

test('a request to join is kept whole, its key a handle never read out; gone once ended', async ({
  page,
}) => {
  await withRelay(page)
  const at = 1_000_000
  const kept = (await call(page, 'request', ['acct-q', { until: at + 1, now: at }])) as Record<
    string,
    unknown
  > | null
  expect(kept).toEqual({
    rid: '000102030405060708090a0b0c0d0e0f',
    signer: 'ab'.repeat(16),
    same: true,
    agrees: true,
    extractable: false,
    readable: false,
  })
  expect(await call(page, 'request', ['acct-q', { until: at, now: at }])).toBeNull()
  expect(
    await call(page, 'request', ['acct-q', { until: at + 1, now: at, forget: true }]),
  ).toBeNull()
})
