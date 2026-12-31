/**
 * A value of an app's commands as it goes between the page and the system: what JSON has a word for as that, and the rest as an object of
 * one key that says what it is. What comes from an app is read here (S18).
 */

/** A thing of the app's: of what kind, by what it is told from the others, and in what it stands. */
export interface Spec {
  readonly want: string
  readonly form: string
  readonly key: Wire
  readonly from?: Wire
}

export type Wire =
  | string
  | number
  | boolean
  | null
  | readonly Wire[]
  | Spec
  | { readonly [K in Single]?: Wire | Readonly<Record<string, Wire>> }

type Single =
  | 'type'
  | 'choice'
  | 'date'
  | 'file'
  | 'record'
  | 'named'
  | 'ordinal'
  | 'range'
  | 'test'
  | 'of'
  | 'tests'
  | 'how'
  | 'it'
  | 'whole'
  | 'place'
  | 'frame'
  | 'point'
  | 'colour'
  | 'bytes'
  | 'size'

export const isSpec = (wire: Wire | undefined): wire is Spec =>
  typeof wire === 'object' && wire !== null && !Array.isArray(wire) && 'want' in wire

const isWire = (value: unknown): value is Wire =>
  value === null ||
  ['string', 'number', 'boolean'].includes(typeof value) ||
  (Array.isArray(value) ? value.every(isWire) : typeof value === 'object')

/** What an app has answered, as whoever asked it hands it on. */
export function readWire(value: unknown): Wire {
  if (!isWire(value)) throw new Error('the app’s answer could not be read')
  return value
}

/** One command as an app is told it: its eight letters, what it is of, and what goes with it by its four. */
export interface Command {
  readonly app: string
  readonly command: string
  readonly direct?: Wire
  readonly fields?: Readonly<Record<string, Wire>>
  /** So many seconds it is waited for. */
  readonly within?: number
  /** The system asks the person whether the app is to be told anything, where it has not, and that is all: the command is given again after. Without it the answer is `asks` where it would. */
  readonly asks?: boolean
}

/** The forms a thing is told by. */
export const BY = {
  name: 'name',
  id: 'ID  ',
  index: 'indx',
  property: 'prop',
  test: 'test',
  range: 'rang',
} as const

/** The names every app has some of its codes by. */
export const COMMON: Readonly<Record<string, string>> = {
  name: 'pnam',
  id: 'ID  ',
  class: 'pcls',
  properties: 'pALL',
  contents: 'pcnt',
  index: 'pidx',
}
