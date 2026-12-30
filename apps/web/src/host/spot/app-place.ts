/**
 * A place of the last picture (`at 640,380`) as what is done there: the control that stands under it,
 * pressed as any other; where none stands, the place itself. The desk knows where the
 * window stood as the picture was taken, and refuses a place of one that has moved since.
 */
import type { Acted, ActOp, ProbeAct } from '@localix-code/hands'
import { pointOf } from '@localix-code/hands'

import type { Args, Known, Outline } from './app-known.ts'
import type { Word } from './app-word.ts'

const NO_PICTURE =
  'a place is one of the last picture of the app: take a `screenshot` first, or name a control'
const NOTHING_THERE = 'no control stands there: name one by its ref or its words'

/** What a pointer may do where no control stands. */
const BARE: ReadonlySet<ActOp> = new Set<ActOp>(['click', 'double', 'context'])

/** The desk's word for a place that had no control and has one now: nothing was pressed. */
const hasCome = (error: unknown): boolean =>
  String(error).includes('stale: a control has come there')

/** The app's side of it: its controls, an act on one of them, and the person's word. */
interface PlacePorts {
  readonly known: Known
  readonly outline: Outline
  readonly ask: (what: string, args: Args) => Promise<unknown>
  readonly word: Word
  /** An act on a control by its ref. */
  readonly act: (one: ProbeAct) => Promise<Acted>
}

/** Acts wherever they are named: a control by its ref, or a place. */
export function placed({ known, outline, ask, word, act }: PlacePorts) {
  /** A place, as the desk is asked about it; null, `ref` is a control's. */
  const placeOf = (ref: string) => {
    const point = pointOf(ref)
    if (point === null) return null
    if (known.picture === null) throw new Error(NO_PICTURE)
    return { ...point, ...known.picture }
  }
  /** The control that stands there now; null, none does. */
  const under = async (at: Args) => {
    const { elements, epoch } = await outline({ at })
    const [control] = elements
    return control === undefined ? null : { ...control, epoch }
  }
  /** A drag lets go over a control, which a place is turned into. */
  const landing = async (one: ProbeAct): Promise<ProbeAct> => {
    const at = one.op === 'drag' ? placeOf(one.value ?? '') : null
    if (at === null) return one
    const control = await under(at)
    if (control === null) throw new Error(NOTHING_THERE)
    return { ...one, value: control.ref }
  }
  /** Acts on the control that stands at that place; null, none does. */
  const onControl = async (one: ProbeAct, at: Args): Promise<Acted | null> => {
    const control = await under(at)
    if (control === null) return null
    const { ref, epoch, role, name } = control
    const acted = await act({ ...one, ref, epoch })
    return { ...acted, on: name === '' ? role : `${role} “${name}”` }
  }
  return async (given: ProbeAct): Promise<Acted> => {
    const one = await landing(given)
    const at = placeOf(one.ref)
    if (at === null) return act(one)
    const acted = await onControl(one, at)
    if (acted !== null) return acted
    if (!BARE.has(one.op)) throw new Error(NOTHING_THERE)
    const told = await word({ does: 'Press', to: 'a place with no name' })
    try {
      await ask('act', { op: one.op, at })
    } catch (error) {
      // The app was still drawing: what stands there by now is pressed as any control is; a yes was to
      // the bare place, and to nothing that has come there since.
      const late = hasCome(error) && told === null ? await onControl(one, at) : null
      if (late === null) throw error
      return late
    }
    return { on: 'a place with no name', ...(told === null ? {} : { adds: told }) }
  }
}
