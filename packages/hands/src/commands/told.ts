/**
 * The values of a program as an app takes them and those of an app as a program has them: a word out of those there are to choose from is a
 * text, a day a `Date`, a file its path, and a thing of the app's one to go on from.
 */
import { Live } from '@localix-code/program'

import type { App } from './app.ts'
import { FilePath, thingOf } from './app.ts'
import { isSecret, mayBeAddress, mayBeSet } from './gate.ts'
import type { Field, Kind } from './terms.ts'
import { camel } from './terms.ts'
import { BY, isSpec } from './wire.ts'
import type { Spec, Wire } from './wire.ts'

type Takes = Pick<Field, 'type'> & { readonly said?: string }
type Named = Readonly<Record<string, unknown>>

const isNamed = (value: unknown): value is Named =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const FILES: ReadonlySet<string> = new Set(['file', 'alias', 'missing value'])

const isPath = (text: string): boolean => /^(?:\/|~\/|~$)/.test(text)

const SIDES = ['x', 'y', 'width', 'height'] as const

/** A frame by its corner and its size, as the system has it: by its sides. */
function frameOf(value: unknown): Wire | null {
  const sides = Array.isArray(value)
    ? value
    : isNamed(value)
      ? SIDES.map((side) => value[side])
      : []
  if (sides.length !== 4 || !sides.every((side) => typeof side === 'number')) return null
  const [x = 0, y = 0, width = 0, height = 0] = sides as readonly number[]
  return { frame: Array.isArray(value) ? [x, y, width, height] : [x, y, x + width, y + height] }
}

function textTo(app: App, text: string, { type, said = '' }: Takes): Wire {
  const code = app.terms.choice(type, text)
  if (code !== null) return { choice: code }
  const choices = app.terms.choicesOf(type)
  if (choices.length > 0 && !type.includes('text'))
    throw new Error(`“${text}” is none to choose from: ${choices.join(', ')}`)
  if (type.includes('type') || type.includes('class')) {
    const kind = app.terms.kind(text)
    if (kind !== null) return { type: kind.code }
  }
  // Words may begin as an address does: it is one where one is meant.
  if (/\burl\b/i.test(said)) mayBeAddress(text, false)
  // Only where nothing but a file is taken: words may begin with a stroke too, and `Path` says a file anywhere.
  return isPath(text) && type.length > 0 && type.every((one) => FILES.has(one))
    ? { file: text }
    : text
}

/** The fields of a thing by the app's codes. Of a thing the app has no word for they are told by their own names; else one that it does not know is an error, for the app would leave it out
 *  and say nothing. */
export function recordTo(app: App, value: Named, kind: Kind | null): Wire {
  const record: Record<string, Wire> = {}
  const named: Record<string, Wire> = {}
  for (const [name, one] of Object.entries(value)) {
    const field = app.terms.field(kind, name)
    mayBeSet(field ?? { said: name, type: [] })
    if (field === null) named[name] = wireOf(app, one, { type: ['any'] })
    else record[field.code] = wireOf(app, one, field)
  }
  const [stray] = Object.keys(named)
  if (stray === undefined) return { record }
  if (kind !== null || Object.keys(record).length > 0) throw new Error(app.terms.lacks(kind, stray))
  return { named }
}

/** A yes or a no, where the app has words of its own for them. */
function flagTo(app: App, flag: boolean, { type }: Takes): Wire {
  const code = app.terms.choice(type, flag ? 'yes' : 'no')
  return code === null ? flag : { choice: code }
}

const NOT_TOLD = 'that is no value an app takes'

/** A thing, a day, a file, a frame, or something with fields of its own. */
function objectTo(app: App, value: object, takes: Takes): Wire {
  if (value instanceof Live) {
    const thing = thingOf(value)
    if (thing === undefined) throw new Error(NOT_TOLD)
    return thing.spec
  }
  if (value instanceof Date) return { date: value.getTime() / 1000 }
  if (value instanceof FilePath) return { file: value.path }
  const frame = takes.type.includes('rectangle') ? frameOf(value) : null
  if (frame !== null) return frame
  if (Array.isArray(value)) return value.map((one: unknown) => wireOf(app, one, takes))
  return recordTo(app, value as Named, app.terms.kind(takes.type[0] ?? ''))
}

/** A value of the program's as the app takes it where such `types` are meant. */
export function wireOf(app: App, value: unknown, takes: Takes): Wire {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return textTo(app, value, takes)
  if (typeof value === 'number') return value
  if (typeof value === 'boolean') return flagTo(app, value, takes)
  if (typeof value === 'object') return objectTo(app, value, takes)
  throw new Error(NOT_TOLD)
}

const numbers = (value: unknown): readonly number[] =>
  Array.isArray(value) ? value.filter((one) => typeof one === 'number') : []

/** The one key that says what a value is. */
type Reads = (value: unknown, app: App, all: Named) => unknown

const READS: Readonly<Record<string, Reads>> = {
  type: (code, { terms }) => {
    const kind = terms.kindOf(String(code))
    return kind === null ? String(code).trim() : camel(kind.said)
  },
  choice: (code, { terms }) => terms.wordOf(String(code)),
  date: (at) => new Date(Number(at) * 1000),
  file: String,
  ordinal: String,
  frame: (sides) => {
    const [x = 0, y = 0, right = 0, bottom = 0] = numbers(sides)
    return { x, y, width: right - x, height: bottom - y }
  },
  point: (at) => {
    const [x = 0, y = 0] = numbers(at)
    return { x, y }
  },
  colour: numbers,
  bytes: (kind, _app, all) => `(${String(all['size'])} bytes of ${String(kind)})`,
}

/** What the app has answered, as the program has it. `thing`: how one of the app's own is held. */
export function valueOf(
  app: App,
  wire: Wire,
  thing: (spec: Spec) => Live,
  kind: Kind | null = null,
): unknown {
  if (wire === null || typeof wire !== 'object') return wire
  if (Array.isArray(wire)) return wire.map((one: Wire) => valueOf(app, one, thing, kind))
  if (isSpec(wire)) return thing(wire)
  const all = wire as Named
  const of = (fields: unknown, nameOf: (key: string) => string) =>
    Object.fromEntries(
      Object.entries(isNamed(fields) ? fields : {}).map(([key, one]) => [
        nameOf(key),
        valueOf(app, one as Wire, thing),
      ]),
    )
  // By the app's codes, or by names of their own, or some of each: what is nobody's to read is left out of either.
  const parts = all['record'] ?? all['named']
  if (parts !== undefined) {
    const fields = isNamed(parts) ? parts : {}
    const type = fields['pcls']
    const own = isNamed(type) ? app.terms.kindOf(String(type['type'])) : kind
    const nameOf = (code: string) => app.terms.nameOf(own, code)
    const told = Object.entries(fields).filter(
      ([code]) => !isSecret({ said: nameOf(code), type: [] }),
    )
    return of(Object.fromEntries(told), nameOf)
  }
  const [key = ''] = Object.keys(all)
  return READS[key]?.(all[key], app, all) ?? null
}

/** Where a thing is, as a program would write it. */
export function saidOf(app: App, wire: Wire | undefined): string {
  if (!isSpec(wire)) return `Application('${app.name}')`
  const { want, form, key, from } = wire
  const of = saidOf(app, from)
  const code = isNamed(key) && typeof key['type'] === 'string' ? key['type'] : ''
  if (form === BY.property) return `${of}.${app.terms.nameOf(null, code)}`
  const all = `${of}.${app.terms.kindOf(want)?.plural ?? want}`
  if (form === BY.name) return `${all}.byName(${JSON.stringify(key)})`
  if (form === BY.id) return `${all}.byId(${JSON.stringify(key)})`
  if (form === BY.index && typeof key === 'number')
    return key > 0 ? `${all}[${key - 1}]` : `${all}.at(${key})`
  if (form === BY.test) return `${all}.whose(…)`
  return form === BY.range ? `${all}.slice(…)` : all
}
