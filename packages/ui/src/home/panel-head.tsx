/**
 * A page inside a panel (its detail, with Back) takes the panel's own head, where the ui frames
 * the panel (`history.tsx`, a Settings section's head, `section-head.tsx`): the path from the panel
 * down to it ("Machines › This Mac › Log") and one Back, its last step's. A page that holds pages
 * of its own (Settings' section, narrow; a machine's page and its Log) puts its step before theirs
 * (`StepScope`), so the head says the whole way and no page draws a second Back. Where nothing
 * offers a head there is none, and the page draws its own.
 */
import type { ReactNode } from 'react'
import { createContext, useContext, useMemo, useRef } from 'react'

import type { CrumbStep } from '../controls/crumb-path.tsx'

/** One step of the way down a panel: its name, and the way back to the step above it. */
export interface PanelHead {
  readonly title: string
  readonly back: () => void
}

/** The head's steps: `title`, then each page down to the one shown; a step above the last goes
 *  back to it by the back of the step under it. */
export function crumbSteps(title: string, path: readonly PanelHead[]): CrumbStep[] {
  return [title, ...path.map((step) => step.title)].map((label, at) => ({
    key: `step-${at}`,
    label,
    go: path[at]?.back ?? null,
  }))
}

/** Claims the panel's head with the path from the panel down to the page shown; [] lets it go. */
export type ClaimHead = (path: readonly PanelHead[]) => void

export const PanelHeadContext = createContext<ClaimHead | null>(null)

export function usePanelHead(): ClaimHead | null {
  return useContext(PanelHeadContext)
}

/** The pages inside claim the head after `step`, the page that holds them; with no step, or no
 *  head to claim, as they would alone. */
export function StepScope(props: {
  readonly step: PanelHead | null
  readonly children: ReactNode
}) {
  const outer = usePanelHead()
  const step = useRef(props.step)
  step.current = props.step
  const claim = useMemo<ClaimHead | null>(
    () =>
      outer === null
        ? null
        : (path) => {
            const above = step.current
            outer(above === null || path.length === 0 ? path : [above, ...path])
          },
    [outer],
  )
  return <PanelHeadContext.Provider value={claim}>{props.children}</PanelHeadContext.Provider>
}
