/**
 * The small window as this one has it (docs/ui.md "Over other apps"): whether the host's shell has it (`setSmallWindow`), and the
 * person's switch, this device's preference, on until they say otherwise. Off, nothing of it is there but the button that opens it: its shortcut is
 * not taken nor listed (`workspace/anywhere.ts`) and nothing is told of what is open (`open-now.ts`).
 */
import { useSyncExternalStore } from 'react'

import { preferences, setPreference, watchPreferences } from '../lib/preferences.ts'
import { chatPlace } from './chat-place.ts'
import type { SmallWindowPort, SmallWindowThere } from './port.ts'

const nothing = () => {}

let port: SmallWindowPort | null = null
/** The person's switch; null, there is no small window here. */
let now: boolean | null = null
/** Each is told whether the person has just chosen the change. */
const watchers = new Set<(chosen: boolean) => void>()

function put(next: boolean | null, chosen: boolean): void {
  if (next === now) return
  now = next
  for (const watcher of watchers) watcher(chosen)
}

/** The host's shell, once at the page's start; the returned call takes it away (a test). */
export function setSmallWindow(next: SmallWindowPort): () => void {
  port = next
  let stop = nothing
  const begin = (there: SmallWindowThere | null) => {
    if (there === null || port !== next) return
    // Nobody has chosen, as far as is known: who had it here once and has it no more had turned it off.
    if (preferences().smallWindow === null) switchSmallWindow(!there.before)
    let { smallWindow: on, smallFull: full } = preferences()
    next.on(on === true)
    next.full(full)
    put(on === true, false)
    stop = watchPreferences(() => {
      const { smallWindow: wanted, smallFull } = preferences()
      if (smallFull !== full) next.full((full = smallFull))
      if (wanted !== on) next.on((on = wanted) === true)
      put(on === true, true)
    })
  }
  // A shell that cannot say has none, and nothing of it shows.
  next.there().then(begin, () => undefined)
  return () => {
    stop()
    if (port !== next) return
    port = null
    put(null, false)
  }
}

/** The person's switch. */
export const switchSmallWindow = (on: boolean): void => setPreference('smallWindow', on)

/** Its window comes out of the chat's field as it is shown next. */
export function comesFrom(): void {
  const at = chatPlace()
  if (at !== null) port?.from(at)
}

/** Opens it over the app the person was in, with the chat that is open here, out of its place: turned
 *  on by that, where it was off. */
export function openSmallWindow(): void {
  switchSmallWindow(true)
  comesFrom()
  port?.open()
}

/** Whether it is there and the person has it on. */
export const smallWindowOn = (): boolean => now === true

/** Calls `watcher` as that changes, with whether the person has just chosen it. */
export function followSmallWindow(watcher: (chosen: boolean) => void): () => void {
  watchers.add(watcher)
  return () => void watchers.delete(watcher)
}

/** Whether it is on, drawn again as that changes; null where there is none. */
export const useSmallWindow = (): boolean | null =>
  useSyncExternalStore(followSmallWindow, () => now)
