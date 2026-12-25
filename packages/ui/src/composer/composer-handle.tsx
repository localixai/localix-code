/**
 * What the screen around a composer may ask of it: the new chat's start rows write an `@` or a
 * `/` into it, a drop anywhere on the screen attaches to it, a tip writes what it tries into it,
 * and the line over it opens its model picker (an agent's sign-in lives there). The screen holds the handle
 * (`useComposerSlot`) and provides it; the composer fills it while it is mounted
 * (`useComposerHandle`). Nothing is asked when no composer is there.
 */
import type { DraftPart } from '@localix-code/contracts'
import type { ReactNode, RefObject } from 'react'
import { createContext, useContext, useEffect, useRef } from 'react'

export interface ComposerHandle {
  /** Writes `@` at the caret and opens its list. */
  readonly mention: () => void
  /** Writes `/` at the start and opens the commands. */
  readonly command: () => void
  /** Adds chips (each once) and focuses the field. */
  readonly attach: (parts: readonly DraftPart[]) => void
  /** Puts parts back, words into the text on a line of their own, and focuses the field. */
  readonly restore: (parts: readonly DraftPart[]) => void
  /** The person asked to write here: the field takes the caret as it comes back, under a finger too,
   *  where a caret that nobody asked for would only bring up the keyboard. */
  readonly write: () => void
  /** Opens the model picker on the chat's agent: its models, or its sign-in. */
  readonly model: () => void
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

/** The screen's composer, as it is when called: null while none is mounted. */
export function useComposerNow(): () => ComposerHandle | null {
  const slot = useContext(SlotContext)
  return () => slot?.current ?? null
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
      write: () => latest.current.write(),
      attach: (parts) => latest.current.attach(parts),
      restore: (parts) => latest.current.restore(parts),
      model: () => latest.current.model(),
    }
    return () => {
      slot.current = null
    }
  }, [slot])
}
