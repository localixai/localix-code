/**
 * The controls an `interact` names, acted on in this order: fields filled, options picked, files
 * given, then the pointer (resting, a click, a double one, a right one, a drag), each on the page
 * as it is just then. A control is named by its ref (`e12`, `[e12]`, or the browser's own `back`,
 * `forward` and `reload`), by its name in the outline, or, where the outline has no name to give (a
 * map, a canvas), by a point of the view (`at 640,380`); the closest names are said when none has
 * it.
 */
import { TOOLBAR } from './reading.ts'

/** What an act does once its control is found, as the probe's `act` names it. */
export type ActOp = 'type' | 'select' | 'upload' | 'hover' | 'click' | 'double' | 'context' | 'drag'

/** One act on a control: as the call named it, the value it takes, where a drag lets go. */
export interface ControlAct {
  readonly op: ActOp
  readonly at: string
  readonly value?: string
  readonly to?: string
}

/** A control of the probe's snapshot, as far as finding one by name needs. */
export interface Control {
  readonly ref: string
  readonly role: string
  readonly name: string
  readonly dialog?: boolean
  /** Further off than the screen below this one. */
  readonly away?: boolean
  /** Where several have the name: the words of its row, and where a link leads. */
  readonly of?: string
  readonly to?: string
}

type Input = Readonly<Record<string, unknown>>

/** A control as a call names it, less the quotes some agents write around a name. */
const unquoted = (at: string): string => at.trim().replace(/^(["'“«])(.+)["'”»]$/s, '$2')

const said = (value: unknown): string | null =>
  typeof value === 'string'
    ? value
    : typeof value === 'number' || typeof value === 'boolean'
      ? String(value)
      : null

const pairs = (value: unknown): [string, string][] =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.entries(value).flatMap(([at, given]) => {
        const text = said(given)
        return text === null ? [] : [[at, text]]
      })
    : []

const several = (value: unknown): string[] =>
  typeof value === 'string'
    ? [value]
    : Array.isArray(value)
      ? value.filter((at): at is string => typeof at === 'string')
      : []

/** The files a control is given, one path or a list, as the act carries them: a line each. */
const files = (value: unknown): [string, string][] =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.entries(value).map(([at, paths]) => [at, several(paths).join('\n')])
    : []

/** The fields that act on controls, in the order they are done. */
const POINTER = [
  ['hover', 'hover'],
  ['click', 'click'],
  ['double_click', 'double'],
  ['right_click', 'context'],
] as const satisfies readonly (readonly [string, ActOp])[]

/** The call's acts in order. One that names no control at all is refused before anything is done. */
export function planActs(input: Input): ControlAct[] {
  const acts: ControlAct[] = [
    ...pairs(input['fill']).map(([at, value]): ControlAct => ({ op: 'type', at, value })),
    ...pairs(input['select']).map(([at, value]): ControlAct => ({ op: 'select', at, value })),
    ...files(input['upload']).map(([at, value]): ControlAct => ({ op: 'upload', at, value })),
    ...POINTER.flatMap(([field, op]) =>
      several(input[field]).map((at): ControlAct => ({ op, at })),
    ),
    ...pairs(input['drag']).map(([at, to]): ControlAct => ({ op: 'drag', at, to })),
  ]
  const empty = acts.find((act) => act.at.trim() === '' || act.to?.trim() === '')
  if (empty !== undefined) {
    throw new Error(
      `\`${empty.at}\` is not a control's ref or name: the outline names them, \`[e12]\``,
    )
  }
  return acts.map((act) => ({
    ...act,
    at: unquoted(act.at),
    ...(act.to === undefined ? {} : { to: unquoted(act.to) }),
  }))
}

const POINT = /^at\s*\(?\s*(\d+(?:\.\d+)?)\s*[,;\s]\s*(\d+(?:\.\d+)?)\s*\)?$/i

/** Whether `ref` is a point of the view, which no snapshot has to have named. */
export const isPoint = (ref: string): boolean => ref.startsWith('at ')

/** A control's ref as a call gives it, or a point as the probe reads one; null when it is a name
 *  instead. A frame's control carries its frame (`f2e12`). */
export function controlRef(at: string): string | null {
  const point = POINT.exec(at.trim())
  if (point !== null) return `at ${point[1]},${point[2]}`
  const bare = at.trim().replace(/^@/, '').replace(/^\[/, '').replace(/\]$/, '')
  if ((TOOLBAR as readonly string[]).includes(bare)) return bare
  return /^(?:f\d+)?e\d+$/.test(bare) ? bare : null
}

/** A name as it is compared: its case and the signs around it (a required field's `*`, a colon, a
 *  menu's `…`) are how a page writes it, not what it is called. */
const plain = (name: string): string =>
  name
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')

/** The roles an act is meant for: of several controls of one name (a label's button beside its
 *  field) the one it fits is the one meant. */
const MEANT: Readonly<Partial<Record<ActOp, RegExp>>> = {
  type: /^(textbox|searchbox|combobox|spinbutton|slider|checkbox|switch|radio)$/,
  select: /^(combobox|listbox|button)$/,
  upload: /^file$/,
}

const said1 = (element: Control): string =>
  element.of === undefined ? element.ref : `${element.ref} (${element.of})`

/** The ones `keep` keeps, or all when it keeps none. */
const narrowed = (found: readonly Control[], keep: (one: Control) => boolean) => {
  const kept = found.filter(keep)
  return kept.length > 0 ? kept : found
}

/** Whether a control is one the act `op` is for, not words that only say a name. */
const fits = (one: Control, op: ActOp): boolean =>
  one.role !== 'text' && (MEANT[op]?.test(one.role) ?? true)

/** The frame of another site a control is in, as its ref carries it (`f2` of `f2e12`); none for the
 *  page's own. */
const frameOf = (one: Control): string | undefined => /^f\d+(?=e)/.exec(one.ref)?.[0]

/** The controls of each frame. `dialog` and `away` say something only beside the controls of the
 *  same document, so a choice by them is made within one. */
const eachFrame = (elements: readonly Control[]): (readonly Control[])[] =>
  [...new Set(elements.map(frameOf))].flatMap((frame) =>
    frame === undefined ? [] : [elements.filter((one) => frameOf(one) === frame)],
  )

/** Of one site's controls the ones in reach: while a dialog covers it, only the dialog's. */
const reachable = (site: readonly Control[]): readonly Control[] => {
  const dialog = site.filter((one) => one.dialog === true)
  return dialog.length > 0 ? dialog : site
}

/** Whether a control is called `name`, but for its case and the signs around it. */
const answers = (one: Control, name: string): boolean =>
  one.name === name || (plain(name) !== '' && plain(one.name) === plain(name))

/** The ones called `name`: exactly, else loosely. */
function called(open: readonly Control[], name: string): readonly Control[] {
  const exact = open.filter((one) => one.name === name)
  return exact.length > 0 ? exact : open.filter((one) => answers(one, name))
}

/** The one control named `name` for an act `op`, chosen among one site's: while a dialog covers it,
 *  only among the dialog's; the near ones before those far down. A name is the page's own first; a
 *  frame of another site is meant only when the page has no such control and no dialog open, and no
 *  other frame has one. None or several: what there is instead. */
export function named(
  elements: readonly Control[],
  name: string,
  op: ActOp = 'click',
): { readonly ref: string } | { readonly why: string } {
  const frames = eachFrame(elements)
  const open = reachable(elements.filter((one) => frameOf(one) === undefined))
  const offers = (site: readonly Control[]) =>
    site.some((one) => answers(one, name) && fits(one, op))
  if (!offers(open) && open.every((one) => one.dialog !== true)) {
    const theirs = frames.map(reachable).filter(offers)
    const [first] = theirs
    if (first !== undefined && theirs.length === 1) return chosen(called(first, name), name, op)
    if (first !== undefined) {
      return tooMany(
        theirs.flatMap((site) => called(site, name)),
        name,
      )
    }
  }
  const found = called(open, name)
  if (found.length > 0) return chosen(found, name, op)
  const lower = name.toLowerCase()
  const near = [...open, ...frames.flat()]
    .filter((element) => element.name !== '' && element.name.toLowerCase().includes(lower))
    .slice(0, 5)
    .map((element) => `"${element.name}" [${element.ref}]`)
  const instead =
    near.length === 0
      ? 'read the page for its refs, or `find` it: a long list draws a row only near it'
      : `the closest: ${near.join(', ')}`
  return { why: `no control is named "${name}"; ${instead}` }
}

/** The one meant of one site's controls of a name, or that they are several. */
function chosen(
  all: readonly Control[],
  name: string,
  op: ActOp,
): { readonly ref: string } | { readonly why: string } {
  // What only says the name (a card, a row's words) is meant when no control has it.
  let found = narrowed(all, (one) => one.role !== 'text')
  found = narrowed(found, (one) => fits(one, op))
  found = narrowed(found, (one) => one.away !== true)
  const [one] = found
  // Links of one name that lead to one place (a picture and its title) are one link.
  const alike = one?.to !== undefined && found.every((other) => other.to === one.to)
  return one !== undefined && (found.length === 1 || alike)
    ? { ref: one.ref }
    : tooMany(found, name)
}

const tooMany = (found: readonly Control[], name: string): { readonly why: string } => ({
  why: `${found.length} controls are named "${name}": ${found.slice(0, 12).map(said1).join(', ')}: name one by its ref`,
})

const DONE: Readonly<Record<ActOp, (at: string, act: ControlAct) => string>> = {
  type: (at) => `Filled ${at}.`,
  select: (at, act) => `Selected "${act.value ?? ''}" in ${at}.`,
  upload: (at, act) => `Gave ${at} ${(act.value ?? '').split('\n').join(', ')}.`,
  hover: (at) => `Pointed at ${at}.`,
  click: (at) => `Clicked ${at}.`,
  double: (at) => `Double-clicked ${at}.`,
  context: (at) => `Right-clicked ${at}.`,
  drag: (at, act) => `Dragged ${at} to ${act.to ?? ''}.`,
}

/** How a done act is said: by its ref, and by the name it was found by. */
export function saidAct(act: ControlAct, ref: string): string {
  const name = act.at.trim()
  const at = controlRef(act.at) !== null ? ref : name === ref ? `"${ref}"` : `"${name}" (${ref})`
  return DONE[act.op](at, act)
}
