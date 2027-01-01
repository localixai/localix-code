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

/** What is written into: an app may draw a whole card anew as one field of it takes the caret or a text, and more than once. */
const WRITTEN: ReadonlySet<string> = new Set(['type', 'select'])
/** So often such a field is looked for, and so long each time. */
const TRIES = 3
const DRAWN_MS = 400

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
  /** `isWritten`: an app puts a new empty line after one that is filled in, and so has more of a name than there were. */
  const now = async ({ role, name, of, nth }: Read, isAgreed: boolean, isWritten: boolean) => {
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
    const isMore = isWritten && name !== ''
    const nths = counted(alike)
    const { at = 0, among = 1 } = nth ?? {}
    return found(
      alike.find(({ ref }) => {
        const place = nths.get(ref)
        // One that is out of sight is among none.
        if (place === undefined) return alike.length === 1
        return place.at === at && (isMore ? place.among >= among : place.among === among)
      }),
    )
  }
  const late = async (control: Read, one: ProbeAct, most = LATE_MS) => {
    const [isAgreed, isWritten] = [one.asked === true, WRITTEN.has(one.op)]
    const end = Date.now() + most
    for (;;) {
      const found = await now(control, isAgreed, isWritten)
      const left = end - Date.now()
      if (found !== null || left <= 0) return found
      await changed(Math.min(left, ANYWAY_MS))
    }
  }
  /** `anywhere`: in another window of the app too, which one that sends or pays is never looked for in. */
  return async (one: ProbeAct, control: Read, anywhere: boolean): Promise<Acted> => {
    const isWritten = WRITTEN.has(one.op)
    // It goes with what it was called: the same control may be another field by now.
    let here = isWritten && control.name !== '' ? { ...one, named: control.name } : one
    for (let left = isWritten ? TRIES : 1; ; left -= 1) {
      try {
        return await act(here)
      } catch (error) {
        // Where a drag lets go is a ref too, of the same old outline.
        if (left === 0 || !isStale(error) || one.op === 'drag') throw error
        const found =
          (await late(control, one, isWritten ? DRAWN_MS : 0)) ??
          ((await reopen()) ? await late(control, one) : null)
        if (found === null || (!anywhere && bookOf(found.epoch) !== bookOf(one.epoch))) throw error
        here = { ...here, ...found }
      }
    }
  }
}
