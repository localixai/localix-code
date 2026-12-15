/**
 * A page inside a panel (its detail, with Back) takes the panel's own head, where the ui frames
 * the panel (`history.tsx`): the path from the panel down to it ("Settings › Machines › This
 * Machine") and one Back, its last step's. A page that holds pages of its own (Settings' section,
 * narrow) puts its step before theirs, so the head says the whole way and no page draws a second
 * Back. In a host's frame without a head (the phone's sheet) there is none, and the page draws its
 * own.
 */
import { createContext, useContext } from 'react'

/** One step of the way down a panel: its name, and the way back to the step above it. */
export interface PanelHead {
  readonly title: string
  readonly back: () => void
}

/** Claims the panel's head with the path from the panel down to the page shown; [] lets it go. */
export type ClaimHead = (path: readonly PanelHead[]) => void

export const PanelHeadContext = createContext<ClaimHead | null>(null)

export function usePanelHead(): ClaimHead | null {
  return useContext(PanelHeadContext)
}
