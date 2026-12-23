/**
 * The agent's tabs over Chrome (`tabs.ts`'s `TabsChrome`). A page beside the chat's tab opens in
 * Chrome's split view where Chrome has it (`splitWithTabId`, Chrome 155), the chat's tab staying
 * in front; elsewhere it is a tab right after the chat's, behind it. A tab of the agent's own with
 * no chat beside (the machine's browser) opens in a window of the agent's own, made unfocused and
 * used again while it is open, in its tab group "Localix": the person's windows, the tab in front
 * of each and their focus are never taken, and they find what the agent opened in one place.
 * Chrome's tab events are followed once, for every watcher (one a caller's tabs) until it stops.
 */
import type { Place, Shows, TabsChrome } from '@localix-code/hands'

import type { OpenedTabs } from './opened-tabs.ts'

/** The group a tab of the agent's own joins in its window. */
const GROUP = 'Localix'

const BLANK = 'about:blank'

const showsOf = (tab: chrome.tabs.Tab): Shows => ({
  title: tab.title ?? '',
  url: tab.url ?? tab.pendingUrl ?? '',
  active: tab.active,
})

/** Chrome's split view, where this Chrome has it. */
const splits = (): boolean => 'createSplit' in chrome.tabs

type CreateWithSplit = Parameters<typeof chrome.tabs.create>[0] & {
  readonly splitWithTabId?: number
}

/**
 * A tab beside `of`, in its window: split with it where Chrome can, else the next tab. The window
 * is always named, since Chrome would otherwise make it in the window focused last, and a split
 * across windows is refused. A split Chrome refuses (a tab already split, a pinned one) falls back
 * to the next tab rather than failing the agent's `open`.
 */
async function besideTab(of: number): Promise<{ id: number; split: boolean }> {
  const home = await chrome.tabs.get(of)
  const next: CreateWithSplit = { url: BLANK, active: false, windowId: home.windowId }
  if (splits()) {
    const split = await chrome.tabs
      .create({ ...next, splitWithTabId: of } satisfies CreateWithSplit)
      .catch(() => null)
    if (split?.id !== undefined) return { id: split.id, split: true }
  }
  const tab = await chrome.tabs.create({ ...next, index: home.index + 1 })
  if (tab.id === undefined) throw new Error('Chrome opened no tab')
  return { id: tab.id, split: false }
}

/** The window of the agent's own, made unfocused the first time and again once closed. */
function agentWindow(): () => Promise<{ windowId: number; tab: number | null }> {
  let known: Promise<number | null> = Promise.resolve(null)
  return () => {
    const next = known.then(async (id) => {
      const open = id === null ? null : await chrome.windows.get(id).catch(() => null)
      if (open?.id !== undefined) return { windowId: open.id, tab: null }
      const made = await chrome.windows.create({ url: BLANK, focused: false })
      const tab = made?.tabs?.[0]?.id
      if (made?.id === undefined || tab === undefined) throw new Error('Chrome opened no window')
      return { windowId: made.id, tab }
    })
    // One window at a time: a second call waits for the first's.
    known = next.then(
      ({ windowId }) => windowId,
      () => null,
    )
    return next
  }
}

/** A tab in the agent's window, in front there alone, in its group Localix. */
async function ownTab(
  window: ReturnType<typeof agentWindow>,
): Promise<{ id: number; split: boolean }> {
  const { windowId, tab: first } = await window()
  const id = first ?? (await chrome.tabs.create({ url: BLANK, active: true, windowId })).id ?? null
  if (id === null) throw new Error('Chrome opened no tab')
  const [group] = await chrome.tabGroups.query({ windowId, title: GROUP })
  if (group === undefined) {
    const made = await chrome.tabs.group({ tabIds: id, createProperties: { windowId } })
    await chrome.tabGroups.update(made, { title: GROUP, color: 'grey' })
  } else await chrome.tabs.group({ tabIds: id, groupId: group.id })
  return { id, split: false }
}

type Heard = Parameters<TabsChrome['watch']>[0]

/** Chrome's tab events, listened to once and told to every watcher. */
function tabEvents(): TabsChrome['watch'] {
  const watchers = new Set<Heard>()
  let listening = false
  const listen = (): void => {
    listening = true
    chrome.tabs.onUpdated.addListener((id, _change, tab) => {
      for (const heard of watchers) heard.saw(id, showsOf(tab))
    })
    // A tab coming to the front sends the one before it back: both are told.
    chrome.tabs.onActivated.addListener(({ windowId }) => {
      chrome.tabs.query({ windowId }).then(
        (tabs) => {
          for (const tab of tabs)
            if (tab.id !== undefined) for (const heard of watchers) heard.saw(tab.id, showsOf(tab))
        },
        () => undefined,
      )
    })
    chrome.tabs.onRemoved.addListener((id) => {
      for (const heard of watchers) heard.gone(id)
    })
  }
  return (heard) => {
    if (!listening) listen()
    watchers.add(heard)
    return () => void watchers.delete(heard)
  }
}

/** Chrome's tabs, with a window of the agent's own and one following of the tabs' events. */
export function makeChromeTabs(): Omit<TabsChrome, 'opened'> {
  const window = agentWindow()
  return {
    create: (place) => (place === null ? ownTab(window) : besideTab(place)),
    remove: async (ids) => {
      await chrome.tabs.remove([...ids])
    },
    watch: tabEvents(),
  }
}

const chromeTabs = makeChromeTabs()

/** Chrome's tabs, and those the pages the agent acts in opened themselves. */
export const tabsWith = (opened: Pick<OpenedTabs, 'by'>): TabsChrome => ({
  ...chromeTabs,
  opened: (of: number, place: Place) => opened.by(of, place),
})
