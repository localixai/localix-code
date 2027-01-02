/** One act on one control: the control found by its ref, by a place of the last picture or by its name, and the act done on it. */
import { controlRef, isPoint, named, saidAct } from './controls.ts'
import type { Purpose } from './control.ts'
import type { ControlAct } from './controls.ts'
import type { Known } from './known.ts'
import { inTheView } from './known.ts'
import type { PagePort, ProbeAct } from './page.ts'
import { pick } from './pick.ts'
import { TOOLBAR } from './reading.ts'

/** A control as an act finds it: its ref and epoch, and what it is where only a part of what it is called was given; or why there
 *  is none. */
export type Found =
  | { readonly ref: string; readonly epoch: string; readonly near?: string }
  | { readonly why: string }

/** Where an act is done, and what whoever asks for it knows of the place. */
export interface Acting {
  readonly page: PagePort
  readonly known: Known
}

/** The one control of that name. */
export async function byName(page: PagePort, name: string, op: Purpose): Promise<Found> {
  const { elements, epoch } = await page.snapshot({ named: name })
  return { ...named(elements, name, op), epoch }
}

/** The control `at` names for an act `op`: by its ref, by a point, or by its name in the page. */
export async function find({ page, known }: Acting, at: string, op: Purpose): Promise<Found> {
  const { issued, lies } = known
  const ref = controlRef(at)
  if (ref === null) return byName(page, at.trim(), op)
  if (isPoint(ref)) return { ref: inTheView(ref, lies), epoch: issued ?? '' }
  if (TOOLBAR.some((control) => control === ref)) return { ref, epoch: issued ?? '' }
  if (issued !== null) return { ref, epoch: issued }
  return { why: `no snapshot of this tab named ${ref}; read the page for its refs` }
}

/** A control that was found. */
type Target = Extract<Found, { readonly ref: string }>

/** One act on a control that was found. */
async function actOn(
  page: PagePort,
  op: ControlAct['op'],
  { ref, epoch }: Target,
  value: string | undefined,
): Promise<void> {
  const probe: ProbeAct = { op, ref, epoch, ...(value === undefined ? {} : { value }) }
  const told = await page.act(probe)
  if (told.drawn !== undefined) await pick(page, probe, told.drawn)
}

/** Carries one act out, and says it; an error says why it was not. */
export async function acted(call: Acting, act: ControlAct): Promise<string> {
  const { page } = call
  const from = await find(call, act.at, act.op)
  if ('why' in from) throw new Missed(act.at.trim(), from.why)
  const { ref, near } = from
  const toolbar = TOOLBAR.find((control) => control === ref)
  if (toolbar !== undefined) {
    await page.toolbar(toolbar)
    return saidAct(act, ref)
  }
  let value = act.value
  if (act.to !== undefined) {
    const over = await find(call, act.to, act.op)
    if ('why' in over) throw new Missed(ref, over.why)
    value = over.ref
  }
  try {
    await actOn(page, act.op, from, value)
    return saidAct(act, ref, near)
  } catch (error) {
    throw new Missed(ref, error instanceof Error ? error.message : String(error))
  }
}

/** Why an act was not done, and the control it was for. */
export class Missed extends Error {
  constructor(
    readonly at: string,
    why: string,
  ) {
    super(why)
  }
}
