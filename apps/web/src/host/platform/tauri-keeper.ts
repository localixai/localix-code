/**
 * The localixd this Mac's app keeps (`keeper`, the macOS shell's `keeper`): what it tells, asked
 * and followed through the shell's `keeper` event, and what the person asks of it in Settings
 * (install, update, show in the Finder). The shell owns every decision; this only
 * carries the calls.
 */
import type { Keeper, KeeperTold, KeeperUpdated } from '@localix-code/ui'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

import { hearUntil } from './tauri-hear.ts'

export const tauriKeeper: Keeper = {
  told: () => invoke<KeeperTold>('keeper_told'),
  watch: (heard) =>
    hearUntil((hear) => listen<KeeperTold>('keeper', ({ payload }) => hear(payload)), heard),
  install: () => invoke<KeeperTold>('keeper_install'),
  update: () => invoke<KeeperUpdated>('keeper_update'),
  reveal: () => invoke<void>('keeper_reveal'),
}
