/**
 * The things of a window as a program has them: each with what it says and is, and what can be done with it, and found by what a
 * program asks for, a role, words, a pattern or several of these at once.
 */
import { TOLD } from '@localix-code/program'

import { likelier } from '../controls.ts'
import type { Part } from './tree.ts'
import { flat, textOf } from './tree.ts'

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
  const plain = word
    .trim()
    .toLowerCase()
    .replaceAll(/[\s_-]/g, '')
  for (const one of [plain, plain.replace(/s$/, ''), plain.replace(/es$/, '')]) {
    const kinds = KINDS[one]
    if (Object.hasOwn(KINDS, one) && kinds !== undefined) return kinds
    if (ROLES.has(one)) return [one]
  }
  return null
}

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

/** Whether it says so itself, and is not only what stands round one that does. */
function saysSo(part: Part, sought: unknown): boolean {
  const { role, name, value } = part
  const all = [name, value, name === '' && FILLED.has(role) ? textOf(part) : '']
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

/** Whether a part is what is asked for. */
export function finder(what: unknown): (part: Part) => boolean {
  if (what === undefined) return ({ ref }) => ref !== null
  if (typeof what === 'string') {
    const kinds = kindsOf(what)
    return kinds === null ? (part) => saysSo(part, what) : ({ role }) => kinds.includes(role)
  }
  if (!isWanted(what)) return (part) => saysSo(part, what)
  const stray = Object.keys(what).find((name) => !ASKED.has(name))
  if (stray !== undefined)
    throw new Error(`a thing is asked for by ${[...ASKED].join(', ')}, not \`${stray}\``)
  const kinds = typeof what['role'] === 'string' ? (kindsOf(what['role']) ?? [what['role']]) : null
  const said = what['name'] ?? what['text']
  return (part) =>
    (kinds === null || kinds.includes(part.role)) &&
    (said === undefined || saysSo(part, said)) &&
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

/** A thing as a program has it. */
function thingOf(part: Part, epoch: string, does: Does): object {
  const text = textOf(part)
  /** What is only read is acted on by what it stands in. */
  const of =
    <A extends readonly unknown[]>(act: (at: unknown, ...args: A) => unknown) =>
    (...args: A): unknown => {
      if (part.ref === null)
        throw new Error(`“${text.slice(0, 60)}” is only read: nothing is done with it`)
      return act(thing, ...args)
    }
  const inside = (what: unknown): Found => ({ epoch, found: flat(part.kids).filter(finder(what)) })
  const thing: object = {
    role: part.role,
    name: part.name,
    text,
    value: part.value,
    ...Object.fromEntries(stateNames.map((name) => [name, part.states.includes(STATES[name])])),
    away: part.away,
    ref: part.ref,
    click: of(does.click),
    double: of(does.double),
    right: of(does.right),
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
    checked: part.states.includes(STATES.on),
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

/** What was found, as a program has it. */
export interface Found {
  readonly epoch: string
  readonly found: readonly Part[]
}

export const thingsOf = ({ epoch, found }: Found, does: Does): object[] =>
  found.map((part) => thingOf(part, epoch, does))

const plain = (words: string): string => words.trim().toLowerCase()

/** The one of them that is likeliest meant: called so whole before one that only has the words, what can be acted on before what is
 *  read, and what is in sight before the rest; null, there is none. */
export function likeliest({ epoch, found }: Found, what: unknown, does: Does): object | null {
  const words = isWanted(what) ? (what['name'] ?? what['text']) : what
  const whole = found.filter(
    ({ name }) => typeof words === 'string' && plain(name) === plain(words),
  )
  const [one] = likelier(whole.length > 0 ? whole : found, 'click')
  return one === undefined ? null : thingOf(one, epoch, does)
}
