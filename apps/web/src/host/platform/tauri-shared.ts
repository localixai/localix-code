/**
 * What other apps share into this one, over the phone plugin's `shared` (`SharedIn.kt`): taken as
 * the page starts to listen, for what opened the app, and again each time the shell says more came
 * (`localix-shared`). What is taken is the page's: the shell keeps no copy.
 */
import { consoleLog } from '@localix-code/runtime'
import type { SharedIn } from '@localix-code/ui'
import { invoke } from '@tauri-apps/api/core'

export function tauriShared(heard: (shared: SharedIn) => void): () => void {
  const take = () =>
    void invoke<readonly SharedIn[]>('plugin:localix-phone|shared').then(
      (items) => items.forEach(heard),
      (error: unknown) => consoleLog.warn(`what was shared: ${String(error)}`),
    )
  addEventListener('localix-shared', take)
  take()
  return () => removeEventListener('localix-shared', take)
}
