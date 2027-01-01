/**
 * One act on one control: the control found by its ref, by a place of the last picture or by its name, looked for again
 * while what a step before has begun may still bring it, and the act done on it. What an `interact` does field by field and a
 * program line by line is done here, so that both find the same.
 */
import { controlRef, isPoint, named, saidAct } from './controls.ts'
import type { Purpose } from './control.ts'
import type { ControlAct, Named } from './controls.ts'
import type { Known } from './known.ts'
import { inTheView } from './known.ts'
import type { Acted, PagePort, ProbeAct } from './page.ts'
import { pick } from './pick.ts'
import { TOOLBAR } from './reading.ts'

/** A control as an act finds it: its ref and epoch, and what it is where only a part of what it is called was given; or why there
 *  is none. */
export type Found =
  | { readonly ref: string; readonly epoch: string; readonly near?: string }
  | { readonly why: string; readonly none?: true }

/** Where an act is done, and what whoever asks for it knows of the place. */
export interface Acting {
  readonly page: PagePort
  readonly known: Known
}

/** How long a control is waited for that a step before may still bring. */
const LATE_MS = 1500
/** It is looked for again after so long though the page told of no change. */
const ANYWAY_MS = 250
/** And so long where one that comes near is there, and the very one may be about to come. */
const NEAR_MS = 120

/** One look for a name: in what is in sight, and, where only one that comes near is there, in all that its list has, since another that
 *  comes as near may stand further down. */
async function look(page: PagePort, name: string, op: Purpose): Promise<Named & { epoch: string }> {
  const { elements, epoch, cut } = await page.snapshot({ named: name, op })
  const found = named(elements, name, op)
  if (cut !== true || !('ref' in found) || found.near === undefined) return { ...found, epoch }
  const whole = await page.snapshot({ named: name, op, all: true })
  return { ...named(whole.elements, name, op), epoch: whole.epoch }
}

/** The one control of that name, looked for again as the page changes while there is none, for so long as something may still bring it (`late`). One that only comes near is taken once it
 *  has been looked for twice: the one that is called so may be about to come. */
export async function byName(
  page: PagePort,
  name: string,
  op: Purpose,
  late = LATE_MS,
): Promise<Found> {
  const end = Date.now() + late
  for (let isLast = page.changed === undefined; ;) {
    const found = await look(page, name, op)
    const left = end - Date.now()
    if ('ref' in found) {
      if (found.near === undefined || isLast) return found
      isLast = true
    } else if (found.none !== true || page.changed === undefined || left <= 0) return found
    const most = Math.min(Math.max(left, 0), isLast ? NEAR_MS : ANYWAY_MS)
    // Where nothing has changed meanwhile another look would find the same.
    if ((await page.changed?.(most)) === false && 'ref' in found) return found
  }
}

/** The control `at` names for an act `op`: by its ref, by a point, or by its name in the page. */
export async function find({ page, known }: Acting, at: string, op: Purpose): Promise<Found> {
  const { issued, lies } = known
  const ref = controlRef(at)
  const isToolbar = TOOLBAR.some((control) => control === ref)
  if (ref === null || (isToolbar && page.toolbar === undefined)) return byName(page, at.trim(), op)
  if (isPoint(ref)) return { ref: inTheView(ref, lies), epoch: issued ?? '' }
  if (isToolbar) return { ref, epoch: issued ?? '' }
  if (issued !== null) return { ref, epoch: issued }
  return { why: `no snapshot of this tab named ${ref}; read the page for its refs` }
}

/** A control that was found. */
export type Target = Extract<Found, { readonly ref: string }>

/** What goes with an act: what is written or picked, and whether another field of the same form is written right after. */
interface Given {
  readonly value?: string | undefined
  readonly more?: boolean
}

/** One act on a control that was found, and what the page told of it. */
export async function actOn(
  page: PagePort,
  op: ControlAct['op'],
  { ref, epoch }: Target,
  { value, more = false }: Given = {},
): Promise<Acted> {
  const probe: ProbeAct = {
    op,
    ref,
    epoch,
    ...(value === undefined ? {} : { value }),
    ...(more ? { more } : {}),
  }
  const told = await page.act(probe)
  if (told.drawn !== undefined) await pick(page, probe, told.drawn)
  return told
}

/** Carries one act out, and says it; an error says why it was not. */
export async function acted(call: Acting, act: ControlAct): Promise<string> {
  const { page } = call
  const from = await find(call, act.at, act.op)
  if ('why' in from) throw new Missed(act.at.trim(), from.why)
  const { ref, near } = from
  const toolbar = TOOLBAR.find((control) => control === ref)
  if (toolbar !== undefined && page.toolbar !== undefined) {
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
    const { on, adds } = await actOn(page, act.op, from, { value })
    const at = near ?? on
    return saidAct(act, ref, {
      ...(at === undefined ? {} : { on: at }),
      ...(adds === undefined ? {} : { adds }),
    })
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
