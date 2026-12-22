/**
 * The agent's tabs over a fake of Chrome's: beside a chat, `w1` is the person's tab and a tab of
 * the agent's own opens beside it, side by side; with no chat beside (another client's agent),
 * every tab is the agent's own, in the window's group. Only the agent's own are ever closed. A
 * chat of Localix Code calls with its scope, and its tabs are keyed under the window's prefix
 * (`c:w1`) here, where they are made; a call with none keys them `w1`.
 */
import { describe, expect, test } from 'bun:test'

import { CHROME_TAB_PREFIX } from '@localix-code/runtime'

import type { Place, TabsChrome } from '../src/tabs.ts'
import { HandTabs } from '../src/tabs.ts'

const failure = (work: Promise<unknown>): Promise<string> =>
  work.then(
    () => 'no error',
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  )

function fake(split = true) {
  let next = 100
  const made: Place[] = []
  const removed: number[] = []
  /** The tabs pages open next. */
  const pages: number[] = []
  const chrome: TabsChrome = {
    create: async (place) => {
      made.push(place)
      next += 1
      return { id: next, split: place !== null && split }
    },
    remove: async (ids) => {
      removed.push(...ids)
    },
    opened: async () => pages.splice(0),
    watch: () => () => undefined,
  }
  return { chrome, made, removed, pages }
}

describe('HandTabs', () => {
  test('beside a chat, w1 is the default and a second page opens side by side', async () => {
    const { chrome, made } = fake()
    const tabs = new HandTabs(7, chrome)
    expect(tabs.get(undefined)).toEqual({ key: 'w1', id: 7 })
    const opened = await tabs.forOpen(undefined, false)
    expect(opened).toEqual({ tab: { key: 'w1', id: 7 }, made: null })
    const beside = await tabs.forOpen(undefined, true)
    expect(beside).toEqual({ tab: { key: 'w2', id: 101 }, made: 'split' })
    expect(made).toEqual([7])
    expect(tabs.get('w2')).toEqual({ key: 'w2', id: 101 })
  })

  test('where Chrome has no split view, the second page is a tab behind the chat’s', async () => {
    const { chrome } = fake(false)
    const tabs = new HandTabs(7, chrome)
    expect((await tabs.forOpen(undefined, true)).made).toBe('behind')
  })

  test('with no chat beside, every open is a tab of its own, and a call with none uses the last', async () => {
    const { chrome, made } = fake()
    const tabs = new HandTabs(null, chrome)
    expect(await failure(Promise.resolve().then(() => tabs.get(undefined)))).toContain(
      'no tab open yet',
    )
    expect((await tabs.forOpen(undefined, false)).tab.key).toBe('w1')
    expect((await tabs.forOpen(undefined, true)).made).toBe('own')
    expect(made).toEqual([null, null])
    expect(tabs.get(undefined).key).toBe('w2')
    expect((await tabs.forOpen('w1', false)).made).toBeNull()
  })

  test("close ends the agent's own tabs and never the person's", async () => {
    const { chrome, removed } = fake()
    const tabs = new HandTabs(7, chrome)
    await tabs.forOpen(undefined, true)
    expect(await failure(tabs.close(['w1']))).toContain("the person's tab beside this chat")
    expect(await failure(tabs.close(['w9']))).toContain('no browser tab `w9`')
    expect(await tabs.close(['w2'])).toEqual(['w2'])
    expect(removed).toEqual([101])
    expect(await failure(Promise.resolve().then(() => tabs.get('w2')))).toContain('`w2`')
  })
})

describe('HandTabs, what is listed and how it is keyed', () => {
  test('a tab a page opened is the agent’s: named, listed and closed as its own', async () => {
    const { chrome, pages, removed } = fake()
    const tabs = new HandTabs(7, chrome)
    pages.push(55)
    expect(await tabs.opened(tabs.get('w1'))).toEqual([{ key: 'w2', id: 55 }])
    expect(tabs.list()[1]?.detail).toContain('yours, opened by a page')
    expect(tabs.get(undefined).key).toBe('w1')
    await tabs.close(['w2'])
    expect(removed).toEqual([55])
  })

  test('with no chat beside, the tab a page opened is the one used next', async () => {
    const { chrome, pages } = fake()
    const tabs = new HandTabs(null, chrome)
    const { tab } = await tabs.forOpen(undefined, false)
    pages.push(55)
    await tabs.opened(tab)
    expect(tabs.get(undefined).key).toBe('w2')
  })

  test('the listing names each tab, the chat’s first', async () => {
    const { chrome } = fake()
    const tabs = new HandTabs(7, chrome)
    await tabs.forOpen(undefined, true)
    expect(tabs.list().map((tab) => tab.key)).toEqual(['w1', 'w2'])
    expect(tabs.list()[0]?.detail).toContain('the tab this chat is beside')
    expect(tabs.list()[1]?.detail).toContain('yours, side by side with w1')
  })

  test("a chat's scoped tabs are keyed under the window's prefix where they are made", async () => {
    const { chrome, removed } = fake()
    const tabs = new HandTabs(null, chrome, CHROME_TAB_PREFIX)
    expect((await tabs.forOpen(undefined, false)).tab.key).toBe('c:w1')
    expect((await tabs.forOpen(undefined, false)).tab.key).toBe('c:w2')
    expect(tabs.list().map((tab) => tab.key)).toEqual(['c:w1', 'c:w2'])
    expect(tabs.get('c:w1')).toEqual({ key: 'c:w1', id: 101 })
    expect(await failure(Promise.resolve().then(() => tabs.get('w1')))).toBe(
      'there is no browser tab `w1`: the tabs are c:w1, c:w2',
    )
    expect(await tabs.close(['c:w2'])).toEqual(['c:w2'])
    expect(removed).toEqual([102])
  })

  test('beside a chat with a prefix, the words name the keyed tab', async () => {
    const { chrome } = fake()
    const tabs = new HandTabs(7, chrome, CHROME_TAB_PREFIX)
    await tabs.forOpen(undefined, true)
    expect(tabs.list()[1]?.detail).toContain('yours, side by side with c:w1')
  })
})
