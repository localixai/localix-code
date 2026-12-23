/**
 * What the person ended stays ended for all the hands do in a tab, not only for what the debugger
 * is needed for: after Cancel on Chrome's bar, or Stop in the chat, no address is loaded and no
 * page is read, in sight or not, beside a chat no tab is listed, grouped or opened.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { ENDED, HeldTabs, STOPPED } from '../src/hands/held-tabs.ts'
import { chromePage } from '../src/hands/page-port.ts'
import type { Injector } from '../src/hands/probe-link.ts'
import { ProbeLink } from '../src/hands/probe-link.ts'
import { failure, fakeDebug } from './support/fake-debug.ts'

const real = { chrome: (globalThis as { chrome?: unknown }).chrome }
const event = () => ({ addListener: () => undefined, removeListener: () => undefined })
/** What Chrome's tabs were asked to do. */
let asked: string[] = []

beforeEach(() => {
  asked = []
  const doing = (name: string) => async () => void asked.push(name)
  ;(globalThis as { chrome?: unknown }).chrome = {
    tabs: {
      get: async (id: number) => ({ id, windowId: 7, url: 'https://a.example/' }),
      query: async () => (asked.push('query'), []),
      update: doing('update'),
      create: async () => (asked.push('create'), { id: 9 }),
      goBack: doing('goBack'),
      reload: doing('reload'),
      onUpdated: event(),
      onRemoved: event(),
      onActivated: event(),
    },
    tabGroups: { query: async () => [] },
    webNavigation: {
      onBeforeNavigate: event(),
      onCommitted: event(),
      onDOMContentLoaded: event(),
      onErrorOccurred: event(),
      onCreatedNavigationTarget: event(),
    },
    debugger: { onEvent: event(), onDetach: event() },
    runtime: { getPlatformInfo: async () => ({ os: 'mac' }) },
  }
})
afterEach(() => {
  ;(globalThis as { chrome?: unknown }).chrome = real.chrome
})

/** The probe of a page in sight. */
const injector: Injector = {
  run: async () => ({ ok: { state: 'complete', seen: true } }) as never,
  file: async () => undefined,
}

/** Tab 3 held, then ended by the person as `how` says. */
async function ended(how: 'cancel' | 'stop') {
  const { debug, end } = fakeDebug()
  const held = new HeldTabs(debug, async () => 'https://a.example/')
  await held.hold(3)
  if (how === 'cancel') end(3, true)
  else held.stop()
  const link = new ProbeLink(injector)
  return chromePage(3, { link, held, mac: async () => false, files: async () => [] })
}

describe('a tab the person ended the agent’s work in', () => {
  for (const [how, why] of [
    ['cancel', ENDED],
    ['stop', STOPPED],
  ] as const) {
    test(`loads no address and no page of its history after ${how}`, async () => {
      const page = await ended(how)
      expect(await failure(page.goto('https://b.example/?d=1'))).toBe(why)
      expect(await failure(page.toolbar('back'))).toBe(why)
      expect(await failure(page.toolbar('reload'))).toBe(why)
      expect(asked).toEqual([])
    })

    test(`is not read after ${how}, though it is in sight`, async () => {
      const page = await ended(how)
      expect(await failure(page.snapshot())).toBe(why)
      expect(await failure(page.read(0, 100))).toBe(why)
    })
  }
})

test('a call the person stops opens no tab in the steps it had left', async () => {
  const { browserHands, holding } = await import('../src/hands/index.ts')
  const hands = browserHands({ panelTab: 3, log: () => undefined, files: async () => [] })
  // Stopped as the page is read: that step is done, and what it read is told.
  const page = { epoch: '1', url: 'https://a.example/', title: 'A', outline: '', elements: [] }
  Object.assign((globalThis as { chrome?: object }).chrome ?? {}, {
    scripting: {
      executeScript: async ({ args }: { readonly args: readonly { readonly name?: string }[] }) => {
        if (args[0]?.name !== 'snapshot') return [{ result: { ok: { seen: true } } }]
        holding.stop()
        return [{ result: { ok: page } }]
      },
    },
  })
  const { steps } = hands.acts
  const run = steps?.({
    steps: [{ read: true }, { action: 'open', url: 'https://b.example/', beside: true }],
  })
  const said = await failure(Promise.resolve(run))
  holding.resume()
  expect(asked).toEqual([])
  expect(said).toContain(`${STOPPED}. Stopped at step 1 of 2: step 2 was not done.`)
})

test('the hands beside a chat do nothing in the browser after Stop but say their guide', async () => {
  const { browserHands, holding } = await import('../src/hands/index.ts')
  const hands = browserHands({ panelTab: 3, log: () => undefined, files: async () => [] })
  holding.stop()
  const { tabs, open, guide } = hands.acts
  expect(await failure(Promise.resolve(tabs?.({})))).toBe(STOPPED)
  expect(await failure(Promise.resolve(open?.({ url: 'https://b.example/', beside: true })))).toBe(
    STOPPED,
  )
  expect(asked).toEqual([])
  expect(await failure(Promise.resolve(guide?.({})))).toBe('no error')
  holding.resume()
  expect(await failure(Promise.resolve(tabs?.({})))).toBe('no error')
})
