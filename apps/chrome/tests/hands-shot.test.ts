/**
 * A tab's picture is given only when it is surely of that tab: Chrome draws whatever tab is in
 * front of the window, so a picture taken while the person switched tabs, at any moment between
 * the check and the picture, is refused rather than given (it could show their own page).
 */
import { afterEach, describe, expect, test } from 'bun:test'

import type { Injector } from '../src/hands/probe-link.ts'
import { ProbeLink } from '../src/hands/probe-link.ts'
import { shoot } from '../src/hands/shot.ts'
import { BEHIND, MOVED } from '../src/hands/shot-words.ts'

const PICTURE = 'data:image/jpeg;base64,AAAA'

/** Chrome with one window (7): the tab in front, and a switch the person makes during a picture. */
function fakeChrome(front: number, switchTo: number | null) {
  let shown = front
  const activated: ((info: { tabId: number; windowId: number }) => void)[] = []
  return {
    tabs: {
      query: async () => [{ id: shown, windowId: 7, active: true }],
      captureVisibleTab: async () => {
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
    listening: () => activated.length,
  }
}

const real = { chrome: (globalThis as { chrome?: unknown }).chrome }
afterEach(() => {
  ;(globalThis as { chrome?: unknown }).chrome = real.chrome
})

const failure = (work: Promise<unknown>): Promise<string> =>
  work.then(
    () => 'no error',
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  )

const injector: Injector = { run: async () => undefined, file: async () => undefined }
const link = new ProbeLink(injector)
const tab = { id: 3, windowId: 7 } as chrome.tabs.Tab & { readonly id: number }

describe('a tab’s picture', () => {
  test('a tab behind another is refused before anything is drawn', async () => {
    const fake = fakeChrome(9, null)
    ;(globalThis as { chrome?: unknown }).chrome = fake
    expect(await failure(shoot(link, injector, { tab, selector: null }))).toBe(BEHIND)
    expect(fake.listening()).toBe(0)
  })

  test('a switch to another tab while the picture is taken refuses it', async () => {
    const fake = fakeChrome(3, 9)
    ;(globalThis as { chrome?: unknown }).chrome = fake
    expect(await failure(shoot(link, injector, { tab, selector: null }))).toBe(MOVED)
    expect(fake.listening()).toBe(0)
  })

  test('a switch away and back again refuses it too', async () => {
    const fake = fakeChrome(3, 3)
    ;(globalThis as { chrome?: unknown }).chrome = fake
    expect(await failure(shoot(link, injector, { tab, selector: null }))).toBe(MOVED)
  })
})
