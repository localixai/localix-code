/**
 * The agent a person chose in the step that asks for one (`agent-step.tsx`), kept for the page and
 * not for the drawing of it: the step gives way to another tab, or to a chat for a moment, while the
 * agent comes in, and is found again with the same agent, never at the question already answered.
 * Kept for each computer apart (its host), and gone with the page: what stands on the computer is
 * read from it then.
 */
import type { HarnessId } from '@localix-code/contracts'
import { useState } from 'react'

import type { UiHost } from '../host.tsx'
import { useHost } from '../host.tsx'

interface Kept {
  /** The row lit in the list; null while the person touched none. */
  readonly chosen: HarnessId | null
  /** The agent the start goes on with; null while the question stands. */
  readonly wanted: HarnessId | null
}

const NONE: Kept = { chosen: null, wanted: null }
const kept = new WeakMap<UiHost, Kept>()

/** What was chosen here, and how to change a part of it. `goesOn`: whether an agent wanted before is
 *  still on its way or here, as the step is drawn again; one taken off the computer meanwhile is
 *  asked about again, never brought back by itself. */
export function useStartChoice(
  goesOn: (id: HarnessId) => boolean,
): readonly [Kept, (change: Partial<Kept>) => void] {
  const host = useHost()
  const [now, set] = useState(() => {
    const was = kept.get(host) ?? NONE
    return was.wanted === null || goesOn(was.wanted) ? was : { ...was, wanted: null }
  })
  const change = (part: Partial<Kept>): void => {
    const next = { ...(kept.get(host) ?? NONE), ...part }
    kept.set(host, next)
    set(next)
  }
  return [now, change]
}

/** The start on `host` came to its end: the next one, if there is ever one, asks anew. */
export const forgetStart = (host: UiHost): void => void kept.delete(host)
