/**
 * The project's last chats in the menu of the app's icon, over the shell's commands: the phone
 * plugin's shortcuts, each opened by the app's own link, and the Mac's Dock (`dock.rs`), whose
 * menu is the window in front's: told again as this window comes in front.
 */
import { consoleLog } from '@localix-code/runtime'
import type { RecentChat } from '@localix-code/ui'
import { routeNow } from '@localix-code/ui'
import { invoke } from '@tauri-apps/api/core'

import { appLinkOf } from '../app-links.ts'

const tell = (command: string, now: readonly object[]) =>
  void invoke(command, { now }).catch((error: unknown) =>
    consoleLog.warn(`the last chats in the icon's menu: ${String(error)}`),
  )

const linked = (now: readonly RecentChat[]) =>
  now.map(({ id, title }) => {
    const link = appLinkOf({ ...routeNow(), chat: id, settings: null })
    return { id, title, link }
  })

/** How the chats are told: to the Dock on a computer (`dock`), else to the phone's icon. */
export function tauriRecents(dock: boolean): (now: readonly RecentChat[]) => void {
  if (!dock) return (now) => tell('plugin:localix-phone|recents', linked(now))
  let last: readonly RecentChat[] = []
  addEventListener('focus', () => tell('recents', last))
  return (now) => {
    last = now
    tell('recents', now)
  }
}
