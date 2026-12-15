/**
 * The app's other windows (`windows`, the macOS shell's `windows.rs`): New Window and a tab torn
 * out open the page again in a window of the app's own, named by the shell (`w2`, `w3`…), what is
 * carried in its address (`window-place.ts`). The menu bar's items go to the window in front, so
 * each window hears only its own (`tauri-menu.ts`). Each window's own title follows its page's,
 * so the Window menu tells them apart (`Localix Code — alpha · Fix the login`).
 */
import type { Carry } from '@localix-code/ui'
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'

import { carryPart } from '../window-place.ts'

/** Opens a window of the app with `carry` in it; `warn` hears why one did not open. */
export function openAppWindow(carry: Carry | null, warn: (text: string) => void): void {
  invoke('window_new', { carry: carryPart(carry) }).catch((error: unknown) =>
    warn(`a new window: ${String(error)}`),
  )
}

/** Keeps this window's title to the page's (`document.title`) as it changes. */
export function followTitle(warn: (text: string) => void): void {
  let told = ''
  const tell = () => {
    if (document.title === told) return
    told = document.title
    getCurrentWebviewWindow()
      .setTitle(told)
      .catch((error: unknown) => warn(`the window's title: ${String(error)}`))
  }
  tell()
  new MutationObserver(tell).observe(document.head, {
    subtree: true,
    childList: true,
    characterData: true,
  })
}
