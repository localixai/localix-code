/**
 * The agent's tabs over Chrome (`tabs.ts`'s `TabsChrome`). A page beside the chat's tab opens in
 * Chrome's split view where Chrome has it (`splitWithTabId`, Chrome 155), the chat's tab staying
 * in front; elsewhere it is a tab right after the chat's, behind it. A tab of the agent's own with
 * no chat beside opens in front in the window the person used last, in its tab group "Localix",
 * so they find what the agent opened in one place.
 */
import type { Shows, TabsChrome } from './tabs.ts'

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

async function ownTab(): Promise<{ id: number; split: boolean }> {
  const last = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => null)
  const windowId = last?.id
  const tab =
    windowId === undefined
      ? ((await chrome.windows.create({ url: BLANK, focused: false }))?.tabs?.[0] ?? null)
      : await chrome.tabs.create({ url: BLANK, active: true, windowId })
  if (tab === null || tab.id === undefined) throw new Error('Chrome opened no tab')
  const [group] = await chrome.tabGroups.query({ windowId: tab.windowId, title: GROUP })
  if (group === undefined) {
    const made = await chrome.tabs.group({
      tabIds: tab.id,
      createProperties: { windowId: tab.windowId },
    })
    await chrome.tabGroups.update(made, { title: GROUP, color: 'grey' })
  } else await chrome.tabs.group({ tabIds: tab.id, groupId: group.id })
  return { id: tab.id, split: false }
}

export const chromeTabs: TabsChrome = {
  create: (place) => (place === null ? ownTab() : besideTab(place)),
  remove: async (ids) => {
    await chrome.tabs.remove([...ids])
  },
  watch: ({ saw, gone }) => {
    chrome.tabs.onUpdated.addListener((id, _change, tab) => saw(id, showsOf(tab)))
    // A tab coming to the front sends the one before it back: both are told.
    chrome.tabs.onActivated.addListener(({ windowId }) => {
      chrome.tabs.query({ windowId }).then(
        (tabs) => {
          for (const tab of tabs) if (tab.id !== undefined) saw(tab.id, showsOf(tab))
        },
        () => undefined,
      )
    })
    chrome.tabs.onRemoved.addListener((id) => gone(id))
  },
}
