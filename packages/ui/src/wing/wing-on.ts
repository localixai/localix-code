/**
 * The small window as this one has it (docs/ui.md "Over other apps"): whether the host's shell has it (`setWing`), and the
 * person's switch, this device's preference. Off, nothing of it is there but the button that opens it: its shortcut is
 * not taken nor listed (`workspace/anywhere.ts`) and nothing is told of what is open (`open-now.ts`).
 */
import { useSyncExternalStore } from 'react'

import { preferences, setPreference, watchPreferences } from '../lib/preferences.ts'
import { chatPlace } from './chat-place.ts'
import type { WingPort } from './wing-port.ts'

const nothing = () => {}

let port: WingPort | null = null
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
export function setWing(next: WingPort): () => void {
  port = next
  let stop = nothing
  const begin = (there: unknown) => {
    if (there === null || port !== next) return
    let { wing: on, wingFull: full } = preferences()
    next.on(on)
    next.full(full)
    put(on, false)
    stop = watchPreferences(() => {
      const { wing: wanted, wingFull } = preferences()
      if (wingFull !== full) next.full((full = wingFull))
      if (wanted !== on) next.on((on = wanted))
      put(on, true)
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
export const switchWing = (on: boolean): void => setPreference('wing', on)

/** Its window comes out of the chat's field as it is shown next. */
export function comesFrom(): void {
  const at = chatPlace()
  if (at !== null) port?.from(at)
}

/** Opens it over the app the person was in, with the chat that is open here, out of its place: turned
 *  on by that, where it was off. */
export function openWing(): void {
  switchWing(true)
  comesFrom()
  port?.open()
}

/** Whether this app can take the person to where the system keeps the microphone's leave. */
export const canAllow = (): boolean => now !== null

/** Shows where that is given. */
export const allowHearing = (): void => port?.allow()

/** Whether the system lets this app hear the microphone, which it asks the person the first time; true where no shell stands
 *  between the page and the system. */
export const mayHear = async (): Promise<boolean> => port === null || (await port.mayHear())

/** Whether it is there and the person has it on. */
export const wingOn = (): boolean => now === true

/** Calls `watcher` as that changes, with whether the person has just chosen it. */
export function followWing(watcher: (chosen: boolean) => void): () => void {
  watchers.add(watcher)
  return () => void watchers.delete(watcher)
}

/** Whether it is on, drawn again as that changes; null where there is none. */
export const useWing = (): boolean | null => useSyncExternalStore(followWing, () => now)
