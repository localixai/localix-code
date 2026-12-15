/**
 * The agent's tabs over a fake of Chrome's API: a tab of the agent's own (the machine's browser,
 * no chat beside) opens in a window of the agent's own, made unfocused, so the person's window,
 * its tab in front and their focus are never taken; the window is used again while it is open, and
 * made again once closed. Chrome's tab events are followed once, for every watcher until it stops.
 */
import { afterEach, describe, expect, test } from 'bun:test'

import { makeChromeTabs } from '../src/hands/tabs-chrome.ts'

type Listener = (...args: never[]) => void

/** A fake of the part of Chrome's API the tabs use, and every call made of it. */
function fakeChrome() {
  const calls: { readonly name: string; readonly args: unknown }[] = []
  const windows = new Set<number>([1])
  const listeners: Record<string, Listener[]> = { updated: [], activated: [], removed: [] }
  let next = 100
  const event = (name: string) => ({
    addListener: (listener: Listener) => listeners[name]?.push(listener),
    removeListener: (listener: Listener) => {
      listeners[name] = (listeners[name] ?? []).filter((one) => one !== listener)
    },
  })
  const api = {
    windows: {
      getLastFocused: async () => (calls.push({ name: 'getLastFocused', args: null }), { id: 1 }),
      get: async (id: number) => {
        if (!windows.has(id)) throw new Error(`No window with id: ${id}.`)
        return { id }
      },
      create: async (args: unknown) => {
        calls.push({ name: 'windows.create', args })
        next += 1
        const id = next
        windows.add(id)
        return { id, tabs: [{ id: (next += 1), windowId: id }] }
      },
      update: async (_id: number, args: unknown) => calls.push({ name: 'windows.update', args }),
    },
    tabs: {
      create: async (args: { windowId?: number }) => {
        calls.push({ name: 'tabs.create', args })
        return { id: (next += 1), windowId: args.windowId }
      },
      update: async (_id: number, args: unknown) => calls.push({ name: 'tabs.update', args }),
      group: async () => 9,
      query: async () => [],
      onUpdated: event('updated'),
      onActivated: event('activated'),
      onRemoved: event('removed'),
    },
    tabGroups: { query: async () => [], update: async () => undefined },
  }
  return { api, calls, windows, listeners }
}

const real = (globalThis as { chrome?: unknown }).chrome
afterEach(() => {
  ;(globalThis as { chrome?: unknown }).chrome = real
})

function installed() {
  const fake = fakeChrome()
  ;(globalThis as { chrome?: unknown }).chrome = fake.api
  return fake
}

describe('a tab of the agent’s own', () => {
  test('opens in an unfocused window of its own, never in the person’s window', async () => {
    const { calls } = installed()
    const tabs = makeChromeTabs()
    await tabs.create(null)
    await tabs.create(null)
    const made = calls.filter((call) => call.name === 'windows.create')
    expect(made).toEqual([{ name: 'windows.create', args: { url: 'about:blank', focused: false } }])
    const own = made.length === 1 ? 101 : -1
    for (const call of calls.filter((one) => one.name === 'tabs.create'))
      expect(call.args).toMatchObject({ windowId: own })
    expect(
      calls.some((call) => call.name === 'windows.update' || call.name === 'tabs.update'),
    ).toBe(false)
    expect(calls.some((call) => call.name === 'getLastFocused')).toBe(false)
  })

  test('a window of its own the person closed is made again', async () => {
    const { calls, windows } = installed()
    const tabs = makeChromeTabs()
    await tabs.create(null)
    windows.delete(101)
    await tabs.create(null)
    expect(calls.filter((call) => call.name === 'windows.create')).toHaveLength(2)
  })
})

describe('Chrome’s tab events', () => {
  test('are followed once and reach each watcher until it stops', () => {
    const { listeners } = installed()
    const tabs = makeChromeTabs()
    const gone: string[] = []
    const stopA = tabs.watch({ saw: () => undefined, gone: (id) => gone.push(`a${id}`) })
    tabs.watch({ saw: () => undefined, gone: (id) => gone.push(`b${id}`) })
    expect(listeners['removed']).toHaveLength(1)
    for (const listener of listeners['removed'] ?? []) (listener as (id: number) => void)(5)
    stopA()
    for (const listener of listeners['removed'] ?? []) (listener as (id: number) => void)(6)
    expect(gone).toEqual(['a5', 'b5', 'b6'])
  })
})
