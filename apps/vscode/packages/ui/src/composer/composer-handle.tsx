/**
 * What the screen around a composer may ask of it: the new chat's start rows write an `@` or a
 * `/` into it, and a drop anywhere on the screen attaches to it. The screen holds the handle
 * (`useComposerSlot`) and provides it; the composer fills it while it is mounted
 * (`useComposerHandle`). Nothing is asked when no composer is there.
 */
import type { DraftPart } from '@localix-acp/contracts'
import type { ReactNode, RefObject } from 'react'
import { createContext, useContext, useEffect, useRef } from 'react'

export interface ComposerHandle {
  /** Writes `@` at the caret and opens its list. */
  readonly mention: () => void
  /** Writes `/` at the start and opens the commands. */
  readonly command: () => void
  /** Adds chips (each once) and focuses the field. */
  readonly attach: (parts: readonly DraftPart[]) => void
}

/** The screen's handle on its composer; empty while no composer is mounted. */
export type Slot = RefObject<ComposerHandle | null>

const SlotContext = createContext<Slot | null>(null)

/** The screen's handle on its composer, to provide around it and to call. */
export function useComposerSlot(): Slot {
  return useRef<ComposerHandle | null>(null)
}

export function ComposerSlot({
  slot,
  children,
}: {
  readonly slot: Slot
  readonly children: ReactNode
}) {
  return <SlotContext.Provider value={slot}>{children}</SlotContext.Provider>
}

/** The composer's side: keeps the screen's handle pointing at its latest actions. */
export function useComposerHandle(handle: ComposerHandle): void {
  const slot = useContext(SlotContext)
  const latest = useRef(handle)
  latest.current = handle
  useEffect(() => {
    if (!slot) return undefined
    slot.current = {
      mention: () => latest.current.mention(),
      command: () => latest.current.command(),
      attach: (parts) => latest.current.attach(parts),
    }
    return () => {
      slot.current = null
    }
  }, [slot])
}
