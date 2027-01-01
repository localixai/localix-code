/**
 * The things of a window as a program has them: each with what it says and is, and what can be done with it, and found by what a
 * program asks for, a role, words, a pattern or several of these at once.
 */
import { TOLD } from '@localix-code/program'

import { likelier } from '../controls.ts'
import { countless } from '../near.ts'
import type { Part } from './tree.ts'
import { flat, pressedAt, textOf } from './tree.ts'

const plain = (words: string): string => words.trim().toLowerCase()

/** What is done with a thing: the first of what each is told. */
export interface Does {
  readonly click: (at: unknown, how?: unknown) => unknown
  readonly double: (at: unknown, how?: unknown) => unknown
  readonly right: (at: unknown, how?: unknown) => unknown
  readonly hover: (at: unknown, how?: unknown) => unknown
  readonly fill: (at: unknown, value: unknown, how?: unknown) => unknown
  readonly select: (at: unknown, option: unknown, how?: unknown) => unknown
  readonly drag: (at: unknown, to: unknown, how?: unknown) => unknown
  readonly show: (at: unknown) => unknown
}

export interface At {
  readonly ref: string
  readonly epoch: string
}

/** What a program calls a kind of thing, where that is not its role. */
const KINDS: Readonly<Record<string, readonly string[]>> = {
  field: ['textbox', 'searchbox', 'combobox', 'spinbutton'],
  input: ['textbox', 'searchbox', 'combobox', 'spinbutton'],
  textfield: ['textbox', 'searchbox'],
  textbox: ['textbox', 'searchbox'],
  textarea: ['textbox'],
  dropdown: ['combobox'],
  popup: ['combobox'],
  toggle: ['switch', 'checkbox'],
  checkbox: ['checkbox', 'switch'],
  image: ['img'],
  title: ['heading'],
  item: ['row', 'option', 'menuitem', 'cell', 'img'],
  listitem: ['row', 'option'],
  treeitem: ['row'],
}
const ROLES: ReadonlySet<string> = new Set([
  'button',
  'link',
  'row',
  'cell',
  'tab',
  'text',
  'heading',
  'textbox',
  'searchbox',
  'combobox',
  'checkbox',
  'switch',
  'radio',
  'slider',
  'spinbutton',
  'option',
  'menuitem',
  'icon',
  'img',
  'list',
  'table',
  'tree',
  'dialog',
  'toolbar',
  'group',
  'form',
])

const STATES = {
  on: 'checked',
  selected: 'selected',
  disabled: 'disabled',
  focused: 'focused',
  expanded: 'expanded',
} as const
type State = keyof typeof STATES
const stateNames = Object.keys(STATES) as readonly State[]

/** The kinds a word names, one or several (`rows` too); null, it is no kind. */
function kindsOf(word: string): readonly string[] | null {
  // The system's own word for one begins with two letters of its own: `AXButton`.
  const bare = plain(word)
    .replaceAll(/[\s_-]/g, '')
    .replace(/^ax/, '')
  for (const one of [bare, bare.replace(/s$/, ''), bare.replace(/es$/, '')]) {
    const kinds = KINDS[one]
    if (Object.hasOwn(KINDS, one) && kinds !== undefined) return kinds
    if (ROLES.has(one)) return [one]
  }
  return null
}

/** Whether a word is a kind of thing before it is a name: `form`, `dialog`. */
export const isKindWord = (what: unknown): what is string =>
  typeof what === 'string' && /^\p{Ll}/u.test(what.trim()) && kindsOf(what) !== null

/** What one is called by the words in it, where it has no name of its own. */
const FILLED: ReadonlySet<string> = new Set([
  'row',
  'cell',
  'option',
  'button',
  'link',
  'menuitem',
  'tab',
  'heading',
])

/** By what a thing is known: what it is called, or its words where it has no name; and what stands in it, which a field may have from anywhere: “Choose a country first” is no name of a city's. */
type Says = (part: Part) => readonly string[]
const called: Says = (part) => [
  part.name,
  part.name === '' && FILLED.has(part.role) ? textOf(part) : '',
]
const held: Says = ({ value }) => [value]

/** Whether it says so itself, and is not only what stands round one that does. */
function saysSo(part: Part, sought: unknown, says: Says): boolean {
  const all = says(part)
  if (sought instanceof RegExp) {
    const pattern = new RegExp(sought.source, sought.flags.replaceAll(/[gy]/g, ''))
    return all.some((said) => said !== '' && pattern.test(said))
  }
  const words = String(sought).trim().toLowerCase()
  return all.some((said) => said.toLowerCase().includes(words))
}

type Wanted = Readonly<Record<string, unknown>>

/** Whether it says by what a thing is to be found, and is none itself. */
export const isWanted = (what: unknown): what is Wanted =>
  typeof what === 'object' &&
  what !== null &&
  !Array.isArray(what) &&
  !(what instanceof RegExp) &&
  !given.has(what)

/** What of a thing a program may ask for by name. */
const ASKED: ReadonlySet<string> = new Set(['role', 'name', 'text', 'in', ...stateNames])

type Is = (part: Part) => boolean

/** What is asked for, the likelier first: where nothing is so, the next is. A word may be a kind of thing and what a button is called: `row` is a kind before it is a name, and
 *  `Options` a name before it is a kind. */
function findersOf(what: unknown): readonly Is[] {
  const kinds = typeof what === 'string' ? kindsOf(what) : null
  if (typeof what !== 'string' || kinds === null) return [finder(what, called), finder(what, held)]
  const isKind: Is = ({ role }) => kinds.includes(role)
  const isCalled: Is = ({ name }) => plain(name) === plain(what)
  return /^\p{Lu}/u.test(what.trim())
    ? [isCalled, isKind, (part) => saysSo(part, what, called), (part) => saysSo(part, what, held)]
    : [isKind, isCalled]
}

/** Whether a part is what is asked for, `says`: by what of it. */
function finder(what: unknown, says: Says): Is {
  if (what === undefined) return ({ ref }) => ref !== null
  if (!isWanted(what)) return (part) => saysSo(part, what, says)
  const stray = Object.keys(what).find((name) => !ASKED.has(name))
  if (stray !== undefined)
    throw new Error(`a thing is asked for by ${[...ASKED].join(', ')}, not \`${stray}\``)
  const kinds = typeof what['role'] === 'string' ? (kindsOf(what['role']) ?? [what['role']]) : null
  const said = what['name'] ?? what['text']
  return (part) =>
    (kinds === null || kinds.includes(part.role)) &&
    (said === undefined || saysSo(part, said, says)) &&
    stateNames.every(
      (name) =>
        what[name] === undefined || part.states.includes(STATES[name]) === Boolean(what[name]),
    )
}

/** As an outline has it, which an agent reads it by. */
function lineOf({ role, name, value, states, ref }: Part, text: string): string {
  const said = name === '' ? text : name
  return (
    [
      role,
      ...(said === '' ? [] : [`"${said}"`]),
      ...states.map((state) => `[${state}]`),
      ...(ref === null ? [] : [`[${ref}]`]),
    ].join(' ') + (value === '' || value === said ? '' : `: ${value}`)
  )
}

/** What it says of its state. Words alone are neither on nor off: beside a switch that is on, `false` would read as the switch's. */
const statesOf = ({ role, states }: Part): Readonly<Record<string, boolean | undefined>> => ({
  ...Object.fromEntries(stateNames.map((name) => [name, states.includes(STATES[name])])),
  ...(role === 'text' || role === 'heading' ? { on: undefined } : {}),
})

/** A thing as a program has it. */
function thingOf(part: Part, epoch: string, does: Does): object {
  const text = textOf(part)
  const read = `“${text.slice(0, 60)}” is only read: nothing is done with it`
  const of =
    <A extends readonly unknown[]>(act: (at: unknown, ...args: A) => unknown) =>
    (...args: A): unknown => {
      if (part.ref === null) throw new Error(read)
      return act(thing, ...args)
    }
  /** A press on words is one on what they stand in. */
  const pressed =
    (act: Does['click']) =>
    (how?: unknown): unknown => {
      const at = pressedAt(part)
      if (at === null) throw new Error(read)
      return act(at === part ? thing : thingOf(at, epoch, does), how)
    }
  const inside = (what: unknown): Found => ({ epoch, found: foundIn(flat(part.kids), what) })
  const thing: object = {
    role: part.role,
    name: part.name,
    text,
    value: part.value,
    ...statesOf(part),
    away: part.away,
    ref: part.ref,
    click: pressed(does.click),
    double: pressed(does.double),
    right: pressed(does.right),
    hover: of(does.hover),
    fill: of(does.fill),
    select: of(does.select),
    drag: of(does.drag),
    show: of(does.show),
    all: (what?: unknown) => thingsOf(inside(what), does),
    one: (what?: unknown) => likeliest(inside(what), what, does),
    [TOLD]: lineOf(part, text),
  }
  // What a page calls the same is read by that too, and is not told among what it has.
  const alike = {
    checked: statesOf(part)['on'],
    label: part.name,
    title: part.name,
    enabled: !part.states.includes(STATES.disabled),
  }
  for (const [name, value] of Object.entries(alike)) Object.defineProperty(thing, name, { value })
  if (part.ref !== null) given.set(thing, { ref: part.ref, epoch })
  return Object.freeze(thing)
}

/** Where each thing that was given stands: a program that gives one back means that. */
const given = new WeakMap<object, At>()

export const placeOf = (what: unknown): At | null =>
  typeof what === 'object' && what !== null ? (given.get(what) ?? null) : null

/** What of the parts is asked for. `reach`: how those that are so are taken from all. */
export function foundIn(
  parts: readonly Part[],
  what: unknown,
  reach: (parts: readonly Part[], is: Is) => readonly Part[] = (all, is) => all.filter(is),
): readonly Part[] {
  for (const is of findersOf(what)) {
    const found = reach(parts, is)
    if (found.length > 0) return found
  }
  return []
}

/** What was found, as a program has it. */
export interface Found {
  readonly epoch: string
  readonly found: readonly Part[]
}

export const thingsOf = ({ epoch, found }: Found, does: Does): object[] =>
  found.map((part) => thingOf(part, epoch, does))

/** What does something as it is pressed, and nothing else: it is known by its whole name alone. */
const DOES: ReadonlySet<string> = new Set(['button', 'menuitem'])

/** The one of them that is likeliest meant: called so whole before one that only has the words, what can be acted on before what is
 *  read, and what is in sight before the rest; null, there is none. A button that is called more than was said is another button. */
export function likeliest({ epoch, found }: Found, what: unknown, does: Does): object | null {
  const words = isWanted(what) ? (what['name'] ?? what['text']) : what
  const isWord = typeof words === 'string'
  const whole = found.filter(({ name }) => isWord && plain(name) === plain(words))
  const known = found.filter(
    ({ role, name }) =>
      !isWord || !DOES.has(role) || countless(name) === countless(words) || kindsOf(words) !== null,
  )
  const [one] = likelier(whole.length > 0 ? whole : known, 'click')
  return one === undefined ? null : thingOf(one, epoch, does)
}
