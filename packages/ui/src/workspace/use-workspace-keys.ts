/**
 * The workspace's keys at work (`keys.ts` says which they are): one listener on the window, in
 * the capture phase so a terminal or the editor under the keys does not take a chord of the
 * workspace first. A key the workspace has no act for here goes on as it would.
 */
import { useEffect, useRef } from 'react'

import type { KeyAsked, WorkspaceKeyId } from './keys.ts'
import { keyOf, onMac } from './keys.ts'

/** What each key does; the tab's place comes with ⌘1…8. */
export type KeyActs = {
  readonly [K in WorkspaceKeyId]?: (asked: Extract<KeyAsked, { id: K }>) => void
}

export function useWorkspaceKeys(acts: KeyActs) {
  // The acts change with every render; the listener reads the latest without being added again.
  const latest = useRef(acts)
  latest.current = acts
  useEffect(() => {
    const mac = onMac()
    const onKey = (event: KeyboardEvent) => {
      const asked = keyOf(event, mac)
      if (asked === null) return
      const act = latest.current[asked.id] as ((asked: KeyAsked) => void) | undefined
      if (act === undefined) return
      event.preventDefault()
      event.stopPropagation()
      act(asked)
    }
    window.addEventListener('keydown', onKey, { capture: true })
    return () => window.removeEventListener('keydown', onKey, { capture: true })
  }, [])
}

/** The document `step` places from the one in front, going round; the first when none is. */
export function stepped(keys: readonly string[], front: string | null, step: number) {
  if (keys.length === 0) return null
  const at = front === null ? -1 : keys.indexOf(front)
  if (at === -1) return keys[step > 0 ? 0 : keys.length - 1] ?? null
  return keys[(at + step + keys.length) % keys.length] ?? null
}
