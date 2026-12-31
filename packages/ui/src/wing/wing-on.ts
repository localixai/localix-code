/**
 * Localix Wing as this window has it (docs/ui.md "Localix Wing"): what the system lets it do, told by
 * the host's shell (`setWing`), and the person's switch, off until they choose it (this device's
 * preference). Off, nothing of it is there but the button that opens it: its shortcut is not taken nor
 * listed (`workspace/anywhere.ts`) and nothing is told of what is open (`open-now.ts`).
 */
import { useSyncExternalStore } from 'react'

import { preferences, setPreference, watchPreferences } from '../lib/preferences.ts'
import type { SpotLeave, SpotLeaves } from '../spot/spot-port.ts'
import { chatPlace } from './chat-place.ts'
import type { WingPort } from './wing-port.ts'
import { hearsWing } from './wing-port.ts'

/** What the system lets it do, and the person's switch. */
export interface WingState {
  readonly there: SpotLeaves
  readonly on: boolean
}

let port: WingPort | null = null
let now: WingState | null = null
/** Each is told whether the person has just chosen the change. */
const watchers = new Set<(chosen: boolean) => void>()

function put(next: WingState | null, chosen: boolean): void {
  if (JSON.stringify(next) === JSON.stringify(now)) return
  now = next
  for (const watcher of watchers) watcher(chosen)
}

/** The host's shell, once at the page's start; the returned call takes it away (a test). */
export function setWing(next: WingPort): () => void {
  port = next
  let stops: readonly (() => void)[] = []
  const begin = (first: SpotLeaves | null) => {
    if (first === null || port !== next) return
    let { wing: on, wingFull: full } = preferences()
    next.on(on)
    next.full(full)
    put({ there: first, on }, false)
    const follow = () => {
      const { wing: wanted, wingFull } = preferences()
      if (wingFull !== full) next.full((full = wingFull))
      if (wanted === on) return
      on = wanted
      next.on(on)
      put(now === null ? null : { ...now, on }, true)
    }
    const hear = hearsWing({ there: ({ there }) => put({ there, on }, false) })
    stops = [watchPreferences(follow), next.hear(hear)]
  }
  // A shell that cannot say has no Wing, and nothing of it shows.
  next.there().then(begin, () => undefined)
  return () => {
    for (const stop of stops) stop()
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

/** Whether this app can take the person to where the system keeps its leaves. */
export const canAllow = (): boolean => now !== null

/** Has the system ask the person for its leave, or shows where that one is given. */
export const allowWing = (what: SpotLeave): void => port?.allow(what)

/** Whether the system lets this app hear the microphone, which it asks the person the first time; true where no shell stands
 *  between the page and the system. */
export const mayHear = async (): Promise<boolean> => port === null || (await port.mayHear())

const look = (): void => port?.look()

/** Looks again what the system lets it do each time the window comes back in front, as the person
 *  gives a leave in the system's own settings; now too. The returned call stops. */
export function watchLeaves(front: EventTarget = globalThis.window): () => void {
  look()
  front.addEventListener('focus', look)
  return () => front.removeEventListener('focus', look)
}

/** Whether it is there and the person has it on. */
export const wingOn = (): boolean => now?.on === true

/** Calls `watcher` as any of it changes, with whether the person has just chosen that. */
export function followWing(watcher: (chosen: boolean) => void): () => void {
  watchers.add(watcher)
  return () => void watchers.delete(watcher)
}

/** What there is of it, drawn again as it changes; null where there is no Wing. */
export const useWing = (): WingState | null => useSyncExternalStore(followWing, () => now)
