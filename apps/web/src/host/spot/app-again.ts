/**
 * An act on a control that has gone from under it, done on the one that stands for it now. A ref is of
 * one outline, and an app draws its controls anew: the person opens the window again, or answers a
 * question about a panel, which shuts by that very press. The control of the same kind and name is
 * then the one that was meant; where several are, or it has no name, the one in its place among as many
 * as there were, and else none is.
 */
import type { Acted, Control, ProbeAct } from '@localix-code/hands'

import type { Outline, Read } from './app-known.ts'
import { bookOf, counted } from './app-known.ts'

const isStale = (error: unknown): boolean => /^(Error: )?stale:/.test(String(error))

/** How long what was opened again may take to show its controls, and between two looks. */
const LATE_MS = 1500
const ANYWAY_MS = 250

interface AgainPorts {
  readonly outline: Outline
  /** One act as the desk does it. */
  readonly act: (one: ProbeAct) => Promise<Acted>
  /** Shows again what the control stood in; false, nothing is known to. */
  readonly reopen: () => Promise<boolean>
  /** Until something has changed, or for so long. */
  readonly changed: (most: number) => Promise<unknown>
}

export function again({ outline, act, reopen, changed }: AgainPorts) {
  const now = async ({ role, name, of, nth }: Read, isAgreed: boolean) => {
    // What has no name is asked for by its role: all there is comes with it.
    const { elements, epoch } = await outline({ named: name === '' ? role : name })
    const alike = elements.filter((one) => one.role === role && one.name === name)
    const found = (one: Control | undefined) => (one === undefined ? null : { ref: one.ref, epoch })
    const [ofIt, ...others] = alike.filter((one) => one.of === of)
    // What the person agreed to is of the very row they were told of, though one alone has such a button by now.
    if (isAgreed || of !== undefined) {
      if (ofIt !== undefined && others.length === 0) return found(ofIt)
      if (isAgreed) return null
    }
    const nths = counted(alike)
    const { at = 0, among = 1 } = nth ?? {}
    return found(
      alike.find(({ ref }) => {
        const place = nths.get(ref)
        // One that is out of sight is among none.
        return place === undefined ? alike.length === 1 : place.at === at && place.among === among
      }),
    )
  }
  const late = async (control: Read, isAgreed: boolean) => {
    const end = Date.now() + LATE_MS
    for (;;) {
      const found = await now(control, isAgreed)
      const left = end - Date.now()
      if (found !== null || left <= 0) return found
      await changed(Math.min(left, ANYWAY_MS))
    }
  }
  /** `anywhere`: in another window of the app too, which one that sends or pays is never looked for in. */
  return async (one: ProbeAct, control: Read, anywhere: boolean): Promise<Acted> => {
    try {
      return await act(one)
    } catch (error) {
      // Where a drag lets go is a ref too, of the same old outline.
      if (!isStale(error) || one.op === 'drag') throw error
      const isAgreed = one.asked === true
      const found =
        (await now(control, isAgreed)) ?? ((await reopen()) ? await late(control, isAgreed) : null)
      if (found === null || (!anywhere && bookOf(found.epoch) !== bookOf(one.epoch))) throw error
      return act({ ...one, ...found })
    }
  }
}
