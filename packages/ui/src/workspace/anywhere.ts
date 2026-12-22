/**
 * The shortcut that works in any app (docs/ui.md "The keyboard reaches everything"): New Session
 * from Any App brings the window in front on a new chat. The system gives such a key to the app's
 * shell alone, so a host with one takes it (`takeAnywhereKeys`) and is told its chord as the person
 * changes it or takes it off; where no host does (a browser), Settings does not list it.
 */
import { showToast } from '../toast/store.ts'
import type { WorkspaceKey } from './key-table.ts'
import { isAnywhere, onMac, WORKSPACE_KEYS } from './key-table.ts'
import { keyLabel } from './keys.ts'
import { bindings, followBindings } from './shortcuts.ts'

let taken = false

/** The shortcuts this host has: all, or all but those that would need the system's keys. */
export const hostKeys = (): readonly WorkspaceKey[] =>
  taken ? WORKSPACE_KEYS : WORKSPACE_KEYS.filter((key) => !isAnywhere(key))

/**
 * The host takes the key from the system: `take` is given the chord now (null for none) and at
 * each change; one the system refuses, as another app holds it, is said to the person who has
 * just chosen it. The returned call stops.
 */
export function takeAnywhereKeys(take: (keys: string | null) => Promise<unknown>): () => void {
  taken = true
  let last = bindings()['new-anywhere']
  take(last).catch(() => undefined)
  const stop = followBindings(() => {
    const next = bindings()['new-anywhere']
    if (next === last) return
    last = next
    take(next).catch(() => {
      if (next === null) return
      showToast(`${keyLabel(next, onMac())} is taken`, 'calm', {
        detail: 'Another app may have it. Choose other keys in Settings.',
      })
    })
  })
  return () => {
    taken = false
    stop()
  }
}
