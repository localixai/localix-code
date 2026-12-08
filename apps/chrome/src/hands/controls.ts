/**
 * The controls an `interact` names, found as the desktop app's pages find them: fields filled,
 * then options picked, then clicks in order, each on the page as it is just then; a control by
 * its ref (`e12`, `@e12`, `[e12]`, or the browser's own `back` and `reload`) or by its exact name
 * in the outline, the closest names said when none has it.
 */
import { TOOLBAR } from './reading.ts'

/** What an act does once its control is found, as the probe's `act` names it. */
type ActOp = 'type' | 'select' | 'click'

/** One act on a control: as the call named it, and the value it takes. */
export interface ControlAct {
  readonly op: ActOp
  readonly at: string
  readonly value?: string
}

/** A control of the probe's snapshot, as far as finding one by name needs. */
export interface Control {
  readonly ref: string
  readonly role: string
  readonly name: string
  readonly dialog?: boolean
}

const pairs = (value: unknown): [string, string][] =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.entries(value).flatMap(([at, text]) => (typeof text === 'string' ? [[at, text]] : []))
    : []

const clicks = (value: unknown): string[] =>
  typeof value === 'string'
    ? [value]
    : Array.isArray(value)
      ? value.filter((at): at is string => typeof at === 'string')
      : []

/** The call's acts in order: fills, selects, clicks. One that names no control at all is refused
 *  before anything is done. */
export function planActs(input: Readonly<Record<string, unknown>>): ControlAct[] {
  const acts: ControlAct[] = [
    ...pairs(input['fill']).map(([at, value]): ControlAct => ({ op: 'type', at, value })),
    ...pairs(input['select']).map(([at, value]): ControlAct => ({ op: 'select', at, value })),
    ...clicks(input['click']).map((at): ControlAct => ({ op: 'click', at })),
  ]
  const empty = acts.find((act) => act.at.trim() === '')
  if (empty !== undefined) {
    throw new Error(
      `\`${empty.at}\` is not a control's ref or name: the outline names them, \`[e12]\``,
    )
  }
  return acts
}

/** A control's ref as a call gives it; null when it is a name instead. */
export function controlRef(at: string): string | null {
  const bare = at.trim().replace(/^@/, '').replace(/^\[/, '').replace(/\]$/, '')
  if ((TOOLBAR as readonly string[]).includes(bare)) return bare
  return /^e\d+$/.test(bare) ? bare : null
}

/** The one control named `name`, exactly, else in another case when none has it exactly; while a
 *  dialog covers the page, only among its controls. None or several: what there is instead. */
export function named(
  elements: readonly Control[],
  name: string,
): { readonly ref: string } | { readonly why: string } {
  const covered = elements.some((element) => element.dialog === true)
  const open = elements.filter((element) => !covered || element.dialog === true)
  let found = open.filter((element) => element.name === name)
  if (found.length === 0) {
    found = open.filter((element) => element.name.toLowerCase() === name.toLowerCase())
  }
  const [one] = found
  if (found.length === 1 && one !== undefined) return { ref: one.ref }
  if (found.length > 1) {
    const refs = found.map((element) => element.ref).join(', ')
    return { why: `${found.length} controls are named "${name}" (${refs}): name one by its ref` }
  }
  const lower = name.toLowerCase()
  const near = open
    .filter((element) => element.name !== '' && element.name.toLowerCase().includes(lower))
    .slice(0, 5)
    .map((element) => `"${element.name}" [${element.ref}]`)
  const instead =
    near.length === 0 ? 'read the page for its refs' : `the closest: ${near.join(', ')}`
  return { why: `no control is named "${name}"; ${instead}` }
}

const DONE: Readonly<Record<ActOp, (at: string, act: ControlAct) => string>> = {
  type: (at) => `Filled ${at}.`,
  select: (at, act) => `Selected "${act.value ?? ''}" in ${at}.`,
  click: (at) => `Clicked ${at}.`,
}

/** How a done act is said: by its ref, and by the name it was found by. */
export function saidAct(act: ControlAct, ref: string): string {
  const name = act.at.trim()
  const at = controlRef(act.at) !== null ? ref : name === ref ? `"${ref}"` : `"${name}" (${ref})`
  return DONE[act.op](at, act)
}
