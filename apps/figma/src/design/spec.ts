/**
 * What an agent asks to be drawn or changed, read from its JSON into plain values before anything
 * in the file is touched: a mistake is said with the place it is at (`layers[0].children[2].fill`),
 * so the agent mends that and asks again, and a drawing is never left half made for one. The words
 * are a stylesheet's, as an outline says them back (`outline.ts`).
 */
import { isRecord } from './layer.ts'

export interface Colour {
  readonly r: number
  readonly g: number
  readonly b: number
  readonly a: number
}

/** A size: a number of points, or as the layout has it. */
export type Size = number | 'fill' | 'hug'
type Sides = readonly [top: number, right: number, bottom: number, left: number]

export interface Shadow {
  readonly x: number
  readonly y: number
  readonly blur: number
  readonly spread: number
  readonly colour: Colour
}

/** What may be set on a layer, drawn or already there; what is absent is left as it is. */
export interface Look {
  readonly name?: string
  readonly x?: number
  readonly y?: number
  readonly width?: Size
  readonly height?: Size
  /** The auto layout of what is inside, or none of it. */
  readonly layout?: 'row' | 'column' | 'none'
  readonly gap?: number
  readonly padding?: Sides
  readonly justify?: 'start' | 'center' | 'end' | 'space-between'
  readonly align?: 'start' | 'center' | 'end'
  /** A colour, or null for none. */
  readonly fill?: Colour | null
  readonly stroke?: Colour | null
  readonly strokeWidth?: number
  readonly radius?: Sides
  readonly opacity?: number
  readonly shadow?: Shadow | null
  readonly text?: string
  readonly font?: string
  readonly weight?: number
  readonly size?: number
  readonly lineHeight?: number
  readonly textAlign?: 'left' | 'center' | 'right'
}

export const KINDS = ['frame', 'text', 'rectangle', 'ellipse', 'svg', 'copy'] as const
type Kind = (typeof KINDS)[number]

export interface Drawn {
  readonly kind: Kind
  readonly look: Look
  /** The source of an `svg`. */
  readonly svg: string | null
  /** The layer a `copy` is of. */
  readonly of: string | null
  readonly children: readonly Drawn[]
}

export interface Change {
  readonly id: string
  readonly remove: boolean
  /** The frame to put it in; null leaves it where it is. */
  readonly into: string | null
  /** Its place among the layers it is with, from 0. */
  readonly index: number | null
  readonly look: Look
}

/** The most layers one call draws or changes. */
export const MOST_LAYERS = 300

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i

const wrong = (at: string, wanted: string): Error => new Error(`${at}: ${wanted}`)

type Read<T> = (value: unknown, at: string) => T

const number: Read<number> = (value, at) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  throw wrong(at, 'a number is needed')
}
const positive: Read<number> = (value, at) => {
  const read = number(value, at)
  if (read < 0) throw wrong(at, 'it may not be below zero')
  return read
}
const words: Read<string> = (value, at) => {
  if (typeof value === 'string') return value
  throw wrong(at, 'text is needed')
}
const oneOf =
  <T extends string>(...choices: readonly T[]): Read<T> =>
  (value, at) => {
    const found = choices.find((choice) => choice === value)
    if (found === undefined) throw wrong(at, `one of ${choices.join(', ')} is needed`)
    return found
  }

/** `#rgb`, `#rgba`, `#rrggbb` or `#rrggbbaa`. */
const colour: Read<Colour> = (value, at) => {
  const digits = typeof value === 'string' ? HEX.exec(value.trim())?.[1] : undefined
  if (digits === undefined) throw wrong(at, 'a colour is written #rrggbb or #rrggbbaa, or none')
  const long = digits.length < 6 ? digits.replaceAll(/./g, '$&$&') : digits
  const part = (from: number): number =>
    long.length > from ? Number.parseInt(long.slice(from, from + 2), 16) / 255 : 1
  return { r: part(0), g: part(2), b: part(4), a: part(6) }
}
const orNone =
  <T>(read: Read<T>): Read<T | null> =>
  (value, at) =>
    value === null || value === 'none' ? null : read(value, at)

const size: Read<Size> = (value, at) => {
  if (value === 'fill' || value === 'hug') return value
  if (typeof value !== 'number') throw wrong(at, 'a number, "fill" or "hug" is needed')
  return positive(value, at)
}

/** One number for every side, two for the ends and the sides, or all four, as a stylesheet has it. */
const sides: Read<Sides> = (value, at) => {
  const all = (Array.isArray(value) ? value : [value]).map((one) => positive(one, at))
  const [top = 0, right = top, bottom = top, left = right] = all
  if (all.length === 0 || all.length > 4) throw wrong(at, 'one, two or four numbers are needed')
  return [top, right, bottom, left]
}

const shadow: Read<Shadow> = (value, at) => {
  if (!isRecord(value)) throw wrong(at, 'an object with x, y, blur, spread and color is needed')
  const part = (key: string): number =>
    value[key] === undefined ? 0 : number(value[key], `${at}.${key}`)
  return {
    x: part('x'),
    y: part('y'),
    blur: value['blur'] === undefined ? 0 : positive(value['blur'], `${at}.blur`),
    spread: part('spread'),
    colour: colour(value['color'], `${at}.color`),
  }
}

const LOOK: { readonly [K in keyof Look]-?: Read<NonNullable<Look[K]> | null> } = {
  name: words,
  x: number,
  y: number,
  width: size,
  height: size,
  layout: oneOf('row', 'column', 'none'),
  gap: number,
  padding: sides,
  justify: oneOf('start', 'center', 'end', 'space-between'),
  align: oneOf('start', 'center', 'end'),
  fill: orNone(colour),
  stroke: orNone(colour),
  strokeWidth: positive,
  radius: sides,
  opacity: (value, at) => Math.min(1, positive(value, at)),
  shadow: orNone(shadow),
  text: words,
  font: words,
  weight: positive,
  size: positive,
  lineHeight: positive,
  textAlign: oneOf('left', 'center', 'right'),
}

type Input = Readonly<Record<string, unknown>>

function lookOf(value: Input, at: string, besides: readonly string[]): Look {
  const unknown = Object.keys(value).filter((key) => !(key in LOOK) && !besides.includes(key))
  if (unknown.length > 0)
    throw wrong(
      at,
      `${unknown.join(', ')} is nothing that can be set; ${[...besides, ...Object.keys(LOOK)].join(', ')} are`,
    )
  const read = Object.entries(LOOK).flatMap(([key, one]) =>
    value[key] === undefined ? [] : [[key, one(value[key], `${at}.${key}`)] as const],
  )
  return Object.fromEntries(read) as Look
}

/** The list under `key`, one given as JSON text read as well, no longer than one call takes. */
function listOf(input: Input, key: string): readonly unknown[] {
  let list = input[key]
  if (typeof list === 'string') {
    try {
      list = JSON.parse(list) as unknown
    } catch (error) {
      throw wrong(key, `it is no JSON: ${String(error)}`)
    }
  }
  if (!Array.isArray(list) || list.length === 0)
    throw wrong(key, 'a list with something in it is needed')
  return list
}

const recordAt = (value: unknown, at: string): Input => {
  if (isRecord(value)) return value
  throw wrong(at, 'an object is needed')
}

/** The layers under `layers`, each with what is in it. */
export function drawnOf(input: Input): readonly Drawn[] {
  let count = 0
  const read = (given: unknown, at: string): Drawn => {
    count += 1
    if (count > MOST_LAYERS)
      throw wrong(at, `one call draws ${MOST_LAYERS} layers: draw the rest into them`)
    const value = recordAt(given, at)
    const kind = oneOf(...KINDS)(value['type'], `${at}.type`)
    const children = value['children'] ?? []
    if (!Array.isArray(children)) throw wrong(`${at}.children`, 'a list is needed')
    if (children.length > 0 && kind !== 'frame')
      throw wrong(`${at}.children`, 'only a frame holds layers')
    const needed = (key: string, of: Kind): string | null =>
      kind === of ? words(value[key], `${at}.${key}`) : null
    needed('text', 'text')
    return {
      kind,
      look: lookOf(value, at, ['type', 'children', 'svg', 'of']),
      svg: needed('svg', 'svg'),
      of: needed('of', 'copy'),
      children: children.map((child, index) => read(child, `${at}.children[${index}]`)),
    }
  }
  return listOf(input, 'layers').map((layer, index) => read(layer, `layers[${index}]`))
}

/** The changes under `changes`: each a layer's id with what to set, or `remove`. */
export function changesOf(input: Input): readonly Change[] {
  const list = listOf(input, 'changes')
  if (list.length > MOST_LAYERS) throw wrong('changes', `one call changes ${MOST_LAYERS} layers`)
  return list.map((given, index) => {
    const at = `changes[${index}]`
    const value = recordAt(given, at)
    return {
      id: words(value['layer'], `${at}.layer`),
      remove: value['remove'] === true,
      into: value['into'] === undefined ? null : words(value['into'], `${at}.into`),
      index:
        value['index'] === undefined ? null : Math.floor(positive(value['index'], `${at}.index`)),
      look: lookOf(value, at, ['layer', 'remove', 'into', 'index']),
    }
  })
}
