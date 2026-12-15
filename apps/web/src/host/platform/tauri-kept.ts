/**
 * The page's few secrets kept by the shell (`kept`, the phone plugin's `kept_read` and
 * `kept_write`): the app's private files, outside the page's storage (`phone/kept.ts`).
 */
import { invoke } from '@tauri-apps/api/core'

import type { KeptShell } from '../phone/kept.ts'

export const tauriKept: KeptShell = {
  read: () => invoke<Record<string, string>>('plugin:localix-phone|kept_read'),
  write: (name, value) => invoke('plugin:localix-phone|kept_write', { name, value }),
}
