/**
 * A tab's picture: as Chrome shows it when the tab is in sight, by the debugger when it is not, so
 * that nobody's view moves; and, where Chrome gives the tab to no debugger, only when it is surely
 * of that tab: a picture taken while the person switched tabs, at any moment between the check and
 * the picture, is refused rather than given (it could show their own page).
 */
import { afterEach, describe, expect, test } from 'bun:test'

import { ENDED, HeldTabs } from '../src/hands/held-tabs.ts'
import type { Injector } from '../src/hands/probe-link.ts'
import { ProbeLink } from '../src/hands/probe-link.ts'
import { shoot } from '../src/hands/shot.ts'
import { BEHIND, MOVED } from '../src/hands/shot-words.ts'
import { failure, fakeDebug } from './support/fake-debug.ts'

const PICTURE = 'data:image/jpeg;base64,AAAA'

/** Chrome with one window (7): the tab in front, and a switch the person makes during a picture. */
function fakeChrome(front: number, switchTo: number | null) {
  let shown = front
  let taken = 0
  const activated: ((info: { tabId: number; windowId: number }) => void)[] = []
  const api = {
    tabs: {
      query: async () => [{ id: shown, windowId: 7, active: true }],
      captureVisibleTab: async () => {
        taken++
        if (switchTo !== null) {
          shown = switchTo
          for (const listener of activated) listener({ tabId: switchTo, windowId: 7 })
        }
        return PICTURE
      },
      onActivated: {
        addListener: (listener: (info: { tabId: number; windowId: number }) => void) =>
          activated.push(listener),
        removeListener: (listener: (info: { tabId: number; windowId: number }) => void) => {
          activated.splice(activated.indexOf(listener), 1)
        },
      },
    },
  }
  ;(globalThis as { chrome?: unknown }).chrome = api
  return { listening: () => activated.length, taken: () => taken }
}

const real = { chrome: (globalThis as { chrome?: unknown }).chrome }
afterEach(() => {
  ;(globalThis as { chrome?: unknown }).chrome = real.chrome
})

/** The probe of a page that says it is in sight. */
const injector: Injector = {
  run: async (_where, func) =>
    (func.name === 'callProbe'
      ? { ok: { state: 'complete', seen: true } }
      : { width: 800, height: 600 }) as never,
  file: async () => undefined,
}
const tab = { id: 3, windowId: 7 } as chrome.tabs.Tab & { readonly id: number }
const subject = { selector: null, full: false, epoch: null }

const of = (refuse?: string) => {
  const fake = fakeDebug(refuse === undefined ? {} : { refuse })
  const held = new HeldTabs(fake.debug, async () => 'https://x.example/')
  return { ...fake, parts: { link: new ProbeLink(injector), injector, held, tab } }
}

describe('a tab’s picture, where Chrome gives the tab to no debugger', () => {
  test('a tab behind another is refused before anything is drawn', async () => {
    const chrome = fakeChrome(9, null)
    expect(await failure(shoot(of('no').parts, subject))).toBe(BEHIND)
    expect(chrome.taken()).toBe(0)
    expect(chrome.listening()).toBe(0)
  })

  test('a switch to another tab while the picture is taken refuses it', async () => {
    const chrome = fakeChrome(3, 9)
    expect(await failure(shoot(of('no').parts, subject))).toBe(MOVED)
    expect(chrome.listening()).toBe(0)
  })

  test('a switch away and back again refuses it too', async () => {
    fakeChrome(3, 3)
    expect(await failure(shoot(of('no').parts, subject))).toBe(MOVED)
  })
})

describe('a tab’s picture, by the debugger', () => {
  test('one behind another is drawn for it, the person’s view left alone', async () => {
    const chrome = fakeChrome(9, null)
    const { parts, attached, sent } = of()
    await failure(shoot(parts, subject))
    expect(attached).toEqual([3])
    expect(sent.map((one) => one.method)).toContain('Page.getLayoutMetrics')
    expect(chrome.taken()).toBe(0)
  })

  test('one in sight needs none: Chrome shows no bar for it', async () => {
    const chrome = fakeChrome(3, null)
    const { parts, attached } = of()
    await failure(shoot(parts, subject))
    expect(chrome.taken()).toBe(1)
    expect(attached).toEqual([])
  })

  test('one the person ended the agent’s work in is not pictured, though it is in sight', async () => {
    const chrome = fakeChrome(3, null)
    const { parts, end } = of()
    await parts.held.hold(3)
    end(3, true)
    expect(await failure(shoot(parts, subject))).toBe(ENDED)
    expect(chrome.taken()).toBe(0)
  })
})
