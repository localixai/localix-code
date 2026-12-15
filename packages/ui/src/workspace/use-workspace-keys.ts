/**
 * The workspace's keys at work (`keys.ts` says which they are): one listener on the window, in
 * the capture phase so a terminal or the editor under the keys does not take a chord of the
 * workspace first. A key the workspace has no act for here goes on as it would, and while
 * Settings records a chord (`shortcuts.ts` `recording`) no key is the workspace's.
 */
import { useEffect, useRef } from 'react'

import type { KeyAsked, Pressed, WorkspaceKeyId } from './keys.ts'
import { keyOf, onMac } from './keys.ts'
import { recording } from './shortcuts.ts'

/** What each key does; the tab's place comes with ⌘1…8. An act that answers `false` had nothing
 * to do here, and the key goes on to what has it (a file's editor its own Find). */
export type KeyActs = {
  readonly [K in WorkspaceKeyId]?: (asked: Extract<KeyAsked, { id: K }>) => unknown
}

/** A key event as the workspace handles it: its press, and what stops it going on. */
type KeyEventLike = Pressed & {
  readonly preventDefault: () => void
  readonly stopPropagation: () => void
}

/**
 * Does the workspace's act for `event`, if it is one of its keys and has an act here, and keeps
 * the key from going on. Nothing while Settings records a chord: that key is the recorder's.
 */
export function actOnKey(event: KeyEventLike, mac: boolean, acts: KeyActs): void {
  if (recording()) return
  const asked = keyOf(event, mac)
  if (asked === null) return
  const act = acts[asked.id] as ((asked: KeyAsked) => unknown) | undefined
  if (act === undefined || act(asked) === false) return
  event.preventDefault()
  event.stopPropagation()
}

/** The acts of the workspace on the screen, for its app menu's items (`menuFired`). */
let shown: { current: KeyActs } | null = null

/**
 * An app menu's item picked (`menu-groups.ts` made it from the table): the workspace on the
 * screen does what the item's key does. `tab-place:3` is the row's third place.
 */
export function menuFired(item: string): void {
  if (shown === null || recording()) return
  const [id, place] = item.split(':')
  if (id === 'tab-place') {
    shown.current['tab-place']?.({ id, place: Number(place) - 1 })
    return
  }
  const act = shown.current[id as WorkspaceKeyId] as ((asked: KeyAsked) => void) | undefined
  act?.({ id } as KeyAsked)
}

export function useWorkspaceKeys(acts: KeyActs) {
  // The acts change with every render; the listener reads the latest without being added again.
  const latest = useRef(acts)
  latest.current = acts
  useEffect(() => {
    shown = latest
    return () => {
      if (shown === latest) shown = null
    }
  }, [])
  useEffect(() => {
    const mac = onMac()
    const onKey = (event: KeyboardEvent) => actOnKey(event, mac, latest.current)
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
