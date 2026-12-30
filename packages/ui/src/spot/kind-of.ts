/**
 * Which kinds a person is at, the nearest first: what is chosen, the control, what it stands in, the
 * page and the window. A control the app does not name is told by what can be done with it, and
 * where nothing can be told the last kind is `strange`, which is looked at and asked about: there
 * is no place with nothing to offer but one that holds a secret. Pure.
 */
import type { KindId } from './kinds.ts'
import type { Place } from './place-kinds.ts'
import type { Can, Control, Part, Spot } from './spot.ts'

/** So many fields together are a form, though nothing calls them one. */
const FORM = 3

const blank = ({ value }: Control): boolean => (value ?? '').trim() === ''

/** The kind of a control by its part; null: it says nothing by itself, what it stands in does. */
const BY_PART: { readonly [P in Part]: (control: Control) => KindId | null } = {
  line: (control) => (blank(control) ? 'line-blank' : 'line-typed'),
  text: (control) => (blank(control) ? 'text-blank' : 'text-typed'),
  search: () => 'search',
  secret: () => null,
  choice: () => 'choice',
  choices: () => 'choice',
  switch: () => 'switch',
  number: () => 'amount',
  slider: () => 'amount',
  rating: () => 'amount',
  date: () => 'date',
  colour: () => 'colour',
  file: () => 'upload',
  button: () => 'button',
  link: () => 'link',
  menu: () => 'menu',
  tab: () => 'tab',
  fold: () => null,
  list: () => 'list',
  tree: () => 'list',
  row: () => null,
  table: () => 'table',
  cell: () => 'cell',
  'heading-cell': () => 'table',
  words: () => 'words',
  heading: () => 'words',
  picture: () => 'picture',
  video: () => 'video',
  formula: () => 'maths',
  progress: () => 'progress',
  level: () => 'progress',
  form: () => 'form',
  dialog: () => 'dialog',
  page: () => 'page',
  toolbar: () => null,
  group: () => null,
  window: () => null,
  unknown: () => null,
}

/** What a control with no known part is, by what the app lets be done with it, the surest first. */
const BY_CAN: readonly (readonly [Can, (control: Control) => KindId])[] = [
  ['write', (control) => (blank(control) ? 'line-blank' : 'line-typed')],
  ['step', () => 'amount'],
  ['choose', () => 'choice'],
  ['unfold', () => 'menu'],
  ['press', () => 'button'],
]

function kindOfControl(control: Control): KindId | null {
  const kind = BY_PART[control.part](control)
  if (kind !== null || control.part !== 'unknown') return kind
  const able = BY_CAN.find(([can]) => control.can.includes(can))
  if (able !== undefined) return able[1](control)
  return (control.value ?? control.name).trim() === '' ? null : 'words'
}

function chosenKind({ chosen }: Spot): KindId | null {
  if (chosen.files.length > 0) return 'chosen-files'
  if (chosen.text.trim() !== '') return chosen.editable ? 'chosen-own' : 'chosen-read'
  return chosen.rows > 0 ? 'chosen-rows' : null
}

/** Nothing here is read, shown or offered: a password, or an app that keeps them. */
const isSecret = ({ path }: Spot, place: Place | null): boolean =>
  place === 'secrets' || path[0]?.part === 'secret'

/** Little by themselves: a button of a question, a line of a letter. What they stand in goes first. */
const SLIGHT: ReadonlySet<KindId> = new Set<KindId>(['button', 'words', 'tab'])

/** Nearest first, each once. */
export function kindsOf(spot: Spot, place: Place | null): readonly KindId[] {
  if (isSecret(spot, place)) return []
  const [here, ...round] = spot.path
  const near = here === undefined ? null : kindOfControl(here)
  const form: KindId | null = spot.fields >= FORM ? 'form' : null
  // What only holds others is known by its part alone: a group that can be pressed is no button.
  const outer = round.map((control) => BY_PART[control.part](control))
  const page: KindId | null = spot.window.address === null ? null : 'page'
  const slight = near !== null && SLIGHT.has(near)
  const inside = slight ? [...outer, form, page] : [near, form, ...outer, page]
  const told = [chosenKind(spot), ...inside].filter((kind) => kind !== null)
  // A place that is known has its window's deeds, and so has an app that told of something in it.
  const alone = told.length === 0 && place === null
  const last: KindId = alone && near === null ? 'strange' : 'window'
  const rest = (alone ? [near, last] : [last, near]).filter((kind) => kind !== null)
  return [...new Set<KindId>([...told, ...rest])]
}
