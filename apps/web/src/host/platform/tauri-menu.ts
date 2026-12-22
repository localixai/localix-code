/**
 * The app's menu bar (`menu-bar`, the macOS shell's `menu.rs`): made from the page's one shortcut
 * table with the chords in effect, again whenever one changes, and each item picked done as its
 * key is (`menuFired`); an item that does nothing now is greyed (`menuOff`, `menu_off`), told
 * again as that changes, after each making and as the window comes in front (the bar is the
 * front window's, `windows.rs`). Check for Updates… opens Settings and looks for a
 * newer localixd there.
 */
import type { Keeper } from '@localix-code/ui'
import {
  bindings,
  checkForUpdates,
  eventFired,
  followBindings,
  followMenuOff,
  menuFired,
  menuGroups,
  menuOff,
} from '@localix-code/ui'
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'

/** What Check for Updates… tells the page. */
const CHECK = 'check-updates'

/** Makes the menus and follows their items; `warn` hears what did not go. */
export function followMenuBar(keeper: Keeper | null, warn: (text: string) => void): void {
  const grey = () =>
    invoke('menu_off', { off: menuOff() }).catch((error: unknown) =>
      warn(`the menu bar's greyed items: ${String(error)}`),
    )
  const make = () =>
    void invoke('menu', { groups: menuGroups(bindings()) })
      .then(grey)
      .catch((error: unknown) => warn(`the menu bar: ${String(error)}`))
  make()
  followBindings(make)
  followMenuOff(() => void grey())
  // The bar is the window in front's: as a window comes in front, its greyed items are told.
  window.addEventListener('focus', () => void grey())
  // The shell tells a picked item to the window in front alone (`menu.rs`).
  void getCurrentWebviewWindow().listen<string>('menu', ({ payload }) => {
    // One of the last chats, from the menu of the app's icon in the Dock (`dock.rs`).
    if (payload.startsWith('chat:')) return eventFired(`${payload}:reply`)
    if (payload !== CHECK) return menuFired(payload)
    menuFired('settings')
    if (keeper !== null) checkForUpdates(keeper)
  })
}
