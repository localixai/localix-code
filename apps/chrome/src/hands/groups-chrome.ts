/**
 * The groups' port over Chrome's `tabs` and `tabGroups`, for the window of the tab the chat is
 * beside (or the panel's own window when it is beside none).
 */
import type { GroupInfo, TabInfo, WindowTabsPort } from '@localix-code/hands'

type Ids = [number, ...number[]]

const listOf = (ids: readonly number[]): Ids => [...ids] as Ids

export function chromeWindowTabs(beside: number | null): WindowTabsPort {
  return {
    window: async () =>
      beside === null
        ? ((await chrome.windows.getCurrent()).id ?? chrome.windows.WINDOW_ID_CURRENT)
        : (await chrome.tabs.get(beside)).windowId,
    tabs: async (windowId) =>
      (await chrome.tabs.query({ windowId })).flatMap((tab): TabInfo[] =>
        tab.id === undefined
          ? []
          : [
              {
                id: tab.id,
                title: tab.title ?? '',
                url: tab.url ?? tab.pendingUrl ?? '',
                groupId: tab.groupId,
                pinned: tab.pinned,
                active: tab.active,
              },
            ],
      ),
    groups: async (windowId) =>
      (await chrome.tabGroups.query({ windowId })).map((group): GroupInfo => ({
        id: group.id,
        title: group.title ?? '',
        color: group.color,
        collapsed: group.collapsed,
      })),
    group: (ids, into, windowId) =>
      chrome.tabs.group(
        into === null
          ? { tabIds: listOf(ids), createProperties: { windowId } }
          : { tabIds: listOf(ids), groupId: into },
      ),
    ungroup: (ids) => chrome.tabs.ungroup(listOf(ids)),
    remove: async (ids) => {
      await chrome.tabs.remove([...ids])
    },
    update: async (groupId, change) => {
      await chrome.tabGroups.update(groupId, change)
    },
  }
}
