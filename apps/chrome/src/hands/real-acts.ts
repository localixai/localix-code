/**
 * The acts of an `interact` carried out in a held tab by the real pointer and keyboard: the probe
 * finds the control, makes it ready and says where it is; the press or the keys are Chrome's. A
 * field is filled the way it takes a value: set whole by the probe where it is not typed into (a
 * date, a range), pressed when it is a box to tick, else typed, and looked at again after: one
 * that did not keep what was typed is typed the other way once.
 */
import type { GivenFile } from '@localix-code/contracts'
import type { Acted, ProbeAct } from '@localix-code/hands'
import { placed, readActed } from '@localix-code/hands'

import type { Held } from './held-tabs.ts'
import type { ProbeLink } from './probe-link.ts'
import { pressChord, typeText } from './real-keys.ts'
import type { Point } from './real-pointer.ts'
import { drag, press, rest } from './real-pointer.ts'
import { upload } from './real-upload.ts'
import { framesOf } from './tab-frames.ts'

/** The tab an act is done in. */
interface In {
  readonly tab: number
  readonly link: ProbeLink
  readonly hold: Held
  /** The files an upload names, by their paths. */
  readonly files: (paths: readonly string[]) => Promise<readonly GivenFile[]>
}

const isPoint = (value: unknown): value is Point =>
  typeof value === 'object' &&
  value !== null &&
  'x' in value &&
  'y' in value &&
  typeof value.x === 'number' &&
  typeof value.y === 'number'

function pointIn(value: unknown): Point {
  if (!isPoint(value)) throw new Error('the probe gave no place to press')
  return { x: value.x, y: value.y }
}

/** A point of a frame as the page around it, and what is around that, shows it. */
async function outward({ tab, link }: In, frame: number, point: Point): Promise<Point> {
  if (frame === 0) return point
  const found = (await framesOf(tab)).find(({ id }) => id === frame)
  const [place] = found?.path ?? []
  if (place === undefined || found?.path.length !== 1) throw new Error('stale: the frame is gone')
  return pointIn(await link.call(tab, 'through', { place, ...point }))
}

/** Where the pointer goes for `act`, in the page's view: the control made ready, its frame in view. */
async function aim(
  at: In,
  act: ProbeAct,
): Promise<{ readonly from: Point; readonly to: Point | null }> {
  const { frame, ref, epoch } = placed(act)
  const value = await at.link.call(at.tab, 'aim', { ...act, ref, epoch }, frame)
  const to = typeof value === 'object' && value !== null && 'to' in value ? value.to : null
  return {
    from: await outward(at, frame, pointIn(value)),
    to: to === null ? null : await outward(at, frame, pointIn(to)),
  }
}

/** What the probe left for the keyboard and the pointer (`probe/typing.ts`, `grab`). */
interface Grabbed {
  readonly text?: string
  readonly keyed?: boolean
  readonly held?: boolean
  readonly press?: boolean
}

const grabbedOf = (value: unknown): Grabbed =>
  typeof value === 'object' && value !== null ? value : {}

/** A field filled. */
async function fill(at: In, act: ProbeAct): Promise<void> {
  const { frame, ref, epoch } = placed(act)
  const ask = { ...act, ref, epoch }
  const { tab, link, hold } = at
  const once = async (other: boolean): Promise<Grabbed> => {
    const field = grabbedOf(await link.call(tab, 'grab', ask, frame))
    if (field.press === true) await press(hold, (await aim(at, { ...act, op: 'click' })).from)
    if (field.text === undefined) return field
    // Several lines are never keys: Enter sends what a chat's field holds.
    const keyed = (field.keyed === true) !== other && !field.text.includes('\n')
    if (field.text !== '') await typeText(hold.send, field.text, keyed)
    else if (field.held === true) await pressChord(hold.send, 'Backspace', false)
    return field
  }
  const kept = async (last: boolean): Promise<boolean> => {
    const said = await link.call(tab, 'kept', { ...ask, last }, frame).catch(() => null)
    return typeof said !== 'object' || said === null || !('kept' in said) || said.kept !== false
  }
  const field = await once(false)
  if (field.text === undefined || (await kept(false))) return
  // The other way: keys to a page that reads them, or all at once to one that got in their way.
  await once(true)
  await kept(true)
}

type Doer = (at: In, act: ProbeAct) => Promise<Acted | void>

const DOERS: Readonly<Record<ProbeAct['op'], Doer>> = {
  type: fill,
  select: async (at, act) => {
    const { frame, ref, epoch } = placed(act)
    return readActed(await at.link.call(at.tab, 'act', { ...act, ref, epoch }, frame))
  },
  upload: async (at, act) => {
    const files = await at.files((act.value ?? '').split('\n').filter((path) => path !== ''))
    const pressed = async () => press(at.hold, (await aim(at, { ...act, op: 'click' })).from)
    await upload({ ...at, press: pressed }, act, files)
  },
  hover: async (at, act) => rest(at.hold, (await aim(at, act)).from),
  click: async (at, act) => press(at.hold, (await aim(at, act)).from),
  double: async (at, act) => press(at.hold, (await aim(at, act)).from, { times: 2 }),
  context: async (at, act) => press(at.hold, (await aim(at, act)).from, { button: 'right' }),
  drag: async (at, act) => {
    const { from, to } = await aim(at, act)
    if (to === null) throw new Error('a drag needs a place to let go')
    await drag(at.hold, from, to)
  },
}

/** `act` carried out by the real pointer and keyboard. */
export const carryOut = async (at: In, act: ProbeAct): Promise<Acted> =>
  (await DOERS[act.op](at, act)) ?? {}
