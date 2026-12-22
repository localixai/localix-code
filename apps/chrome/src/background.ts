/**
 * The extension's service worker: it opens the chat beside the tab whose toolbar button was
 * pressed (or its shortcut, `_execute_action`), or whose page was right-clicked to ask about it or
 * its selection, as that tab's own panel (`setOptions` with the tab, then `open`, both in the
 * click's turn, since Chrome opens a side panel only in answer to the person). The panel is off
 * for every other tab, so switching tabs hides it and coming back shows it again. What a
 * right-click puts into the draft waits in the session's storage for the panel (`asks.ts`). It
 * also serves the machine's browser to the person's other clients for as long as it runs
 * (`machine/`): an agent of the app opens its pages in this Chrome.
 */
import { askKey, askParts, MENU } from './asks.ts'
import { chromeDebug } from './hands/debug.ts'
import { holding } from './hands/index.ts'
import { letGoOfLeftovers } from './hands/leftovers.ts'
import { serveWhileRunning } from './machine/worker.ts'
import { panelPath } from './panel-path.ts'

/* oxlint-disable no-console -- the worker's console is where Chrome shows its errors. */
const said = (what: string) => (error: unknown) =>
  console.error(`${what}: ${error instanceof Error ? error.message : String(error)}`)
/* oxlint-enable no-console */

/** Off by default: a panel shows only beside the tabs it was opened for. */
const offEverywhere = (): void => {
  chrome.sidePanel.setOptions({ enabled: false }).catch(said('turning the panel off'))
  // The click is the extension's own: it opens the panel for its tab.
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: false })
    .catch(said('setting the button'))
}

/** The page's right-click menu: ask about the selection, or about the page. */
const menus = (): void => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU.selection,
      title: 'Ask Localix Code about “%s”',
      contexts: ['selection'],
    })
    chrome.contextMenus.create({
      id: MENU.page,
      title: 'Ask Localix Code about this page',
      contexts: ['page'],
    })
  })
}

chrome.runtime.onInstalled.addListener(() => {
  offEverywhere()
  menus()
})
chrome.runtime.onStartup.addListener(offEverywhere)

/** The chat beside `tabId`, opened in the person's turn. */
function openBeside(tabId: number): void {
  chrome.sidePanel
    .setOptions({ tabId, path: panelPath(tabId), enabled: true })
    .catch(said('preparing the panel'))
  chrome.sidePanel.open({ tabId }).catch(said('opening the panel'))
}

chrome.action.onClicked.addListener((tab) => {
  if (tab.id !== undefined) openBeside(tab.id)
})

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const parts = askParts(info.menuItemId, info.selectionText ?? '')
  if (parts === null || tab?.id === undefined) return
  openBeside(tab.id)
  if (parts.length > 0)
    chrome.storage.session
      .set({ [askKey(tab.id)]: { parts, at: Date.now() } })
      .catch(said('keeping the question'))
})

// Every start of the worker: Chrome's, the extension's install or update, or a wake after it slept.
// What the run before it held is nobody's now.
letGoOfLeftovers(holding, chromeDebug, chrome.storage.session).catch(
  said('letting go of tabs held before'),
)
serveWhileRunning()
