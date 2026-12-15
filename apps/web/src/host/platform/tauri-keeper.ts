/**
 * The localixd this Mac's app keeps (`keeper`, the macOS shell's `keeper`): what it tells, asked
 * and followed through the shell's `keeper` event, and what the person asks of it in Settings
 * (install, update, restart, show in the Finder). The shell owns every decision; this only
 * carries the calls.
 */
import type { Keeper, KeeperTold, KeeperUpdated } from '@localix-code/ui'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

/** Follows the shell's `keeper` event; the stop works before the listening has begun too. */
function watchKeeper(heard: (told: KeeperTold) => void): () => void {
  let stopped = false
  let stop: (() => void) | null = null
  void listen<KeeperTold>('keeper', (event) => heard(event.payload)).then((unlisten) => {
    if (stopped) unlisten()
    else stop = unlisten
  })
  return () => {
    stopped = true
    stop?.()
  }
}

export const tauriKeeper: Keeper = {
  told: () => invoke<KeeperTold>('keeper_told'),
  watch: watchKeeper,
  install: () => invoke<KeeperTold>('keeper_install'),
  update: () => invoke<KeeperUpdated>('keeper_update'),
  restart: () => invoke<void>('keeper_restart'),
  reveal: () => invoke<void>('keeper_reveal'),
}
