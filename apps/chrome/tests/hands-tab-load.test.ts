/**
 * A tab a page opened, waited for until its document is there (`tab-load.ts`), over a fake of
 * Chrome's events and a clock of the test's: watched once the act that opened it is over, so its
 * navigation has often committed before the watch began. A page that is there is read at once, a
 * slow one once it has come, a page Chrome lets no script into a moment and no longer, and a tab
 * that closed not at all. No timer outlives the wait.
 */
import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test'

import { followed, loadedTab } from '../src/hands/tab-load.ts'

const TAB = 5
const URL_OF_IT = 'https://shop.example/seats'

type Heard = (...told: unknown[]) => void

/** Chrome with one tab, as `tab` says; `parsed` answers a script put into its page once the
 *  page's document is parsed, as Chrome does. */
function chromeWith(tab: Record<string, unknown>) {
  const heard = new Map<string, Set<Heard>>()
  const event = (name: string) => {
    const all = new Set<Heard>()
    heard.set(name, all)
    return {
      addListener: (one: Heard) => all.add(one),
      removeListener: (one: Heard) => all.delete(one),
    }
  }
  const scripts: { readonly ran: (value: unknown) => void; readonly not: (why: Error) => void }[] =
    []
  ;(globalThis as { chrome?: unknown }).chrome = {
    webNavigation: {
      onBeforeNavigate: event('before'),
      onCommitted: event('committed'),
      onDOMContentLoaded: event('parsed'),
      onErrorOccurred: event('failed'),
    },
    tabs: {
      get: async (id: number) => ({ id, ...tab }),
      onUpdated: event('updated'),
      onRemoved: event('removed'),
    },
    scripting: {
      executeScript: () =>
        new Promise((done, not) => {
          scripts.push({ ran: (result) => done([{ result }]), not })
        }),
    },
  }
  const tell = (name: string, ...told: unknown[]): void => {
    for (const one of heard.get(name) ?? []) one(...told)
  }
  return {
    /** A navigation event of the tab's own page. */
    went: (name: 'before' | 'committed' | 'parsed') => tell(name, { tabId: TAB, frameId: 0 }),
    removed: () => tell('removed', TAB, {}),
    /** The page's document is parsed: scripts put into it run, and say whether it is a page. */
    parsed: (page: boolean) => {
      for (const { ran } of scripts.splice(0)) ran(page)
    },
    /** Chrome does not run the scripts put into the page, and says `why`. */
    refused: (why: string) => {
      for (const { not } of scripts.splice(0)) not(new Error(why))
    },
    /** What Chrome says of the tab from now on. */
    now: (next: Record<string, unknown>) => {
      tab = next
    },
    /** How many listeners are left behind. */
    left: () => [...heard.values()].reduce((sum, all) => sum + all.size, 0),
  }
}

/** Every promise that can go on now went on. */
const turns = async (): Promise<void> => {
  for (let turn = 0; turn < 20; turn++) await Promise.resolve()
}

/** `work` followed: whether it is over, after the clock went `ms` on. */
function watching(work: Promise<unknown>) {
  let over = false
  void work.then(() => (over = true))
  return async (ms: number): Promise<boolean> => {
    await turns()
    jest.advanceTimersByTime(ms)
    await turns()
    return over
  }
}

const real = (globalThis as { chrome?: unknown }).chrome
beforeEach(() => {
  jest.useFakeTimers()
})
afterEach(() => {
  jest.useRealTimers()
  ;(globalThis as { chrome?: unknown }).chrome = real
})

describe('a tab a page opened', () => {
  test('is read as soon as its document came, its navigation committed before the watch', async () => {
    const chrome = chromeWith({ status: 'loading', url: URL_OF_IT })
    const over = watching(loadedTab(TAB))
    expect(await over(100)).toBe(false)
    chrome.went('parsed')
    expect(await over(0)).toBe(true)
    expect(chrome.left()).toBe(0)
  })

  test('is read at once when its document was parsed already and only its pictures load', async () => {
    const chrome = chromeWith({ status: 'loading', url: URL_OF_IT })
    const over = watching(loadedTab(TAB))
    await over(0)
    chrome.parsed(true)
    expect(await over(0)).toBe(true)
    expect(jest.getTimerCount()).toBe(0)
  })

  test('is waited for while its page is slow, and no longer than a page is', async () => {
    chromeWith({ status: 'loading', url: URL_OF_IT })
    const over = watching(loadedTab(TAB))
    expect(await over(14_000)).toBe(false)
    expect(await over(1000)).toBe(true)
  })

  test('on its way from a blank page is waited for past that page', async () => {
    const chrome = chromeWith({ status: 'loading', pendingUrl: URL_OF_IT })
    const over = watching(loadedTab(TAB))
    await over(0)
    chrome.parsed(false)
    expect(await over(3000)).toBe(false)
    chrome.went('committed')
    expect(await over(3000)).toBe(false)
    chrome.went('parsed')
    expect(await over(0)).toBe(true)
  })

  test('that is blank and goes nowhere is taken as it is after a moment', async () => {
    chromeWith({ status: 'loading' })
    const over = watching(loadedTab(TAB))
    expect(await over(1900)).toBe(false)
    expect(await over(100)).toBe(true)
  })

  test('that closed is waited for no longer', async () => {
    const chrome = chromeWith({ status: 'loading' })
    const over = watching(loadedTab(TAB))
    await over(0)
    chrome.removed()
    expect(await over(0)).toBe(true)
  })
})

test('a tab its own act closed is waited for no longer', async () => {
  const chrome = chromeWith({ status: 'complete', url: URL_OF_IT })
  const over = watching(
    followed(TAB, async () => {
      chrome.removed()
    }),
  )
  expect(await over(0)).toBe(true)
})

const GALLERY = 'The extensions gallery cannot be scripted.'
/** Chrome's refusals of a page by its rules: it runs no script there, however long one waits. */
const NEVER = [
  GALLERY,
  'Cannot access a chrome:// URL',
  'Cannot access contents of url "https://shop.example/seats". Extension manifest must request permission to access this host.',
  'This page cannot be scripted due to an ExtensionsSettings policy.',
]

describe('a tab whose page Chrome runs no script in', () => {
  test.each(NEVER)('is taken as it is after a moment: %s', async (why) => {
    const chrome = chromeWith({ status: 'loading', url: URL_OF_IT })
    const over = watching(loadedTab(TAB))
    await over(0)
    chrome.refused(why)
    expect(await over(1900)).toBe(false)
    expect(await over(100)).toBe(true)
    expect(jest.getTimerCount()).toBe(0)
    expect(chrome.left()).toBe(0)
  })

  test('is read as soon as its document comes', async () => {
    const chrome = chromeWith({ status: 'loading', url: URL_OF_IT })
    const over = watching(loadedTab(TAB))
    await over(0)
    chrome.refused(GALLERY)
    expect(await over(500)).toBe(false)
    chrome.went('parsed')
    expect(await over(0)).toBe(true)
    expect(jest.getTimerCount()).toBe(0)
  })

  test('is waited for when it goes to another page meanwhile', async () => {
    const chrome = chromeWith({ status: 'loading', url: URL_OF_IT })
    const over = watching(loadedTab(TAB))
    await over(0)
    chrome.refused(GALLERY)
    await over(500)
    chrome.went('before')
    expect(await over(5000)).toBe(false)
    chrome.went('committed')
    chrome.went('parsed')
    expect(await over(0)).toBe(true)
  })

  test('is waited for when the page refused was the one before it', async () => {
    const chrome = chromeWith({ status: 'loading', pendingUrl: URL_OF_IT })
    const over = watching(loadedTab(TAB))
    await over(0)
    chrome.refused('Cannot access contents of url "about:blank".')
    expect(await over(5000)).toBe(false)
    chrome.went('committed')
    chrome.went('parsed')
    expect(await over(0)).toBe(true)
  })

  test('is waited for when its page came as the one before it was refused', async () => {
    const chrome = chromeWith({ status: 'loading', pendingUrl: URL_OF_IT })
    const over = watching(loadedTab(TAB))
    await over(0)
    chrome.now({ status: 'loading', url: URL_OF_IT })
    chrome.went('committed')
    chrome.refused('Cannot access contents of url "about:blank".')
    expect(await over(5000)).toBe(false)
    chrome.went('parsed')
    expect(await over(0)).toBe(true)
  })

  test.each(['Frame with ID 0 was removed.', 'The tab was closed.', 'something new'])(
    'is waited for when the refusal is no rule of its page: %s',
    async (why) => {
      const chrome = chromeWith({ status: 'loading', url: URL_OF_IT })
      const over = watching(loadedTab(TAB))
      await over(0)
      chrome.refused(why)
      expect(await over(5000)).toBe(false)
      chrome.went('parsed')
      expect(await over(0)).toBe(true)
    },
  )
})
