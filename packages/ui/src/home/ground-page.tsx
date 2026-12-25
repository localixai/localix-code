/**
 * A page a person goes into on the window's own ground (an agent's sign-in where a new chat would
 * be, a subagent's own work in the chat's place), with one head. On a phone the window's top line
 * carries it: Back in the drawer's place, as for a page of Settings, and the page's name with what is
 * true of it under it, so there is never a second head under the line. Elsewhere the page draws its
 * own. Every page offers its Back to the system too, unless its host's layers already do.
 */
import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'

import type { ListEntry } from '../controls/option-list.tsx'
import { offerList } from '../lib/back-steps.ts'
import { usePhoneWindow } from '../lib/screen.ts'
import { useSlots } from '../slots.tsx'

/** What a page has beside it to turn to (a chat's other subagents), chosen from its name. */
export interface GroundOthers {
  readonly label: string
  readonly entries: readonly ListEntry[]
  readonly pick: (id: string) => void
}

export interface GroundPage {
  /** Its name; none where the page says it itself in large type. */
  readonly title?: string
  /** What is true of it now, under its name. */
  readonly place?: ReactNode
  readonly others?: GroundOthers | undefined
  readonly back: () => void
}

/** The page in front on the ground; null while there is none. */
let ground: GroundPage | null = null
const listeners = new Set<() => void>()

function put(next: GroundPage | null): void {
  ground = next
  for (const listener of listeners) listener()
}

/** The ground's page, for the top line to carry; null for none. */
export const useGroundLine = (): GroundPage | null =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    () => ground,
    () => null,
  )

/** Whether a phone window's top line is there to carry a page's head. */
function useLined(): boolean {
  // A window lists its computers: a screen with no window around it has no line.
  const windowed = useSlots().machines !== undefined
  return usePhoneWindow() && windowed
}

/** Gives a phone window's top line the page's head while it is drawn, `page` made once by its owner
 *  for as long as it says the same; whether the line has it, so the page draws none of its own. */
export function useGroundPage(page: GroundPage): boolean {
  const lined = useLined()
  useEffect(() => {
    if (!lined) return undefined
    put(page)
    return () => put(null)
  }, [lined, page])
  return lined
}

/** Offers `back` to the system and to a phone window's top line while the page is drawn; whether the
 *  line has it. */
export function useGroundBack(back: (() => void) | undefined): boolean {
  const latest = useRef(back)
  latest.current = back
  const lined = useLined()
  const has = back !== undefined
  useEffect(() => {
    if (!has) return undefined
    const run = (): void => latest.current?.()
    const withdraw = offerList(run)
    if (lined) put({ back: run })
    return () => {
      withdraw()
      if (lined) put(null)
    }
  }, [has, lined])
  return lined
}
