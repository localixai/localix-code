/**
 * Forward compatibility of the generated decoders (D3; ACP v2, "Enum and tagged-union variants"):
 * a value a newer daemon adds must not break a released client. The SDK 0.6.1 decoders refused a
 * whole `initialize` answer for one new capability; this fails before that ships again.
 *
 * Every string enum and tagged union a client receives is open (the `other` fallback) or listed
 * in `CLOSED` with a reason; what a client sends is closed, and no shape with an enum is both.
 * Then for every open place of every shape a client receives, a small value of the shape with
 * `"future-value"` there (an object of another kind, for a union) is read by the shape's decoder,
 * the value kept. `crates/contracts/tests/schema/forward.rs` holds the Rust types to the same.
 */
import { describe, expect, test } from 'bun:test'

import * as decode from '../src/generated/decoders.js'
import type { Decoder } from '../src/generated/runtime/decode.js'
import {
  FUTURE,
  type Node,
  pointer,
  readSchema,
  type Schema,
  type Site,
  sides,
  sites,
  type Step,
} from './schema-sites.js'

/** Received enums that stay closed, `${shape}${place}`: none today (the Rust test's `CLOSED`). */
const CLOSED: readonly string[] = []

/** Strings a pattern of the schema takes; a new pattern none fits fails here: add one. */
const STRINGS = [
  'alpha',
  'NAME',
  'AAAA',
  'epoch000:0',
  'epoch000.0.0',
  '0'.repeat(22),
  '0'.repeat(32),
  '0'.repeat(64),
  '2026-12-06',
  '2026-12-06T00:00:00Z',
  '#0a1b2c',
]

const schema = readSchema()
const { received, sent } = sides(schema)
const ref = (node: Node) => schema.defs[String(node['$ref']).replace('#/$defs/', '')] ?? {}
const known = (node: Node) =>
  ((node['anyOf'] ?? node['oneOf'] ?? []) as Node[]).filter((a) => a['title'] !== 'other')

function text(node: Node): string {
  const pattern = node['pattern']
  if (node['format'] === 'date') return '2026-12-06'
  if (node['format'] === 'date-time') return '2026-12-06T00:00:00Z'
  if (typeof pattern !== 'string') return 'a'.repeat(Math.max(1, Number(node['minLength'] ?? 1)))
  const fits = STRINGS.find((s) => new RegExp(pattern, 'u').test(s))
  if (fits === undefined) throw new Error(`no string of STRINGS fits ${pattern}`)
  return fits
}

function object(node: Node): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const fields = (node['properties'] ?? {}) as Record<string, Node>
  for (const [name, field] of Object.entries(fields)) out[name] = small(field)
  const extra = node['additionalProperties']
  if (typeof extra !== 'object' || extra === null) return out
  const names = (node['required'] ?? []) as string[]
  const keys = names.length > 0 ? names : Object.keys(fields).length > 0 ? [] : [key(node)]
  for (const name of keys) if (!(name in out)) out[name] = small(extra as Node)
  return out
}

function key(node: Node): string {
  const names = (node['propertyNames'] ?? {}) as Node
  const first = known(names)[0]?.['const']
  return typeof first === 'string'
    ? first
    : typeof names['pattern'] === 'string'
      ? text(names)
      : 'key'
}

/** A small value `node` takes: every field, one item, the least number. */
function small(node: Node): unknown {
  if (node['$ref'] !== undefined) return small(ref(node))
  if (node['const'] !== undefined) return node['const']
  if (Array.isArray(node['enum'])) return node['enum'][0]
  const first = known(node)[0]
  if (first !== undefined) return small(first)
  const types = node['type']
  return typed(node, Array.isArray(types) ? (types.find((t) => t !== 'null') ?? 'null') : types)
}

/** A small value of the JSON type `type` that `node` takes. */
function typed(node: Node, type: unknown): unknown {
  if (type === 'string') return text(node)
  if (type === 'integer' || type === 'number') {
    return Number(node['minimum'] ?? Number(node['exclusiveMinimum'] ?? -1) + 1)
  }
  if (type === 'boolean') return true
  if (type === 'null') return null
  if (type === 'array') {
    return Number(node['maxItems'] ?? 1) === 0 ? [] : [small(node['items'] as Node)]
  }
  if (type === 'object') return object(node)
  return 0 // `{}`: anything
}

/** Puts `future` at every place `at` names in `value`; how many it put. */
function place(value: unknown, at: readonly Step[], future: unknown): number {
  const [step, ...rest] = at
  if (typeof value !== 'object' || value === null || step === undefined) return 0
  const holder = value as Record<string, unknown>
  const put = (name: string): number => {
    if (rest.length > 0) return place(holder[name], rest, future)
    holder[name] = structuredClone(future)
    return 1
  }
  if ('field' in step) return step.field in holder ? put(step.field) : 0
  if ('key' in step) {
    const any = Object.values(holder)[0]
    if (any === undefined) return 0
    holder[String(future)] = any
    return 1
  }
  return Object.keys(holder).reduce((n, name) => n + put(name), 0)
}

function decoderOf(def: string): Decoder<unknown> | undefined {
  return (decode as Record<string, unknown>)[`decode${def}`] as Decoder<unknown> | undefined
}

/** What reading the shape with a newer value at the site finds wrong, or `null`. */
function newerRead(on: Schema, site: Site): string | null {
  const decoder = decoderOf(site.def)
  if (decoder === undefined) return 'no decoder'
  const today = small(on.defs[site.def] ?? {})
  const base = decoder(today)
  if (!base.ok) return `a value of today does not read: ${JSON.stringify(base.error)}`
  // A site at the shape's root is the whole value.
  const value = site.at.length === 0 ? structuredClone(site.future) : today
  if (value === today && place(value, site.at, site.future) === 0) return 'no such place'
  const read = decoder(value)
  if (!read.ok) return `refused at ${read.error.path}: ${read.error.message}`
  return JSON.stringify(read.value).includes(FUTURE) ? null : 'the value was not kept'
}

describe('a newer daemon is read', () => {
  const all = [...received].flatMap((def) => sites(schema, def))

  test('every received enum is open, or closed for a reason', () => {
    const wrong = all.filter((s) => !s.open && !CLOSED.includes(`${s.def}${pointer(s)}`))
    expect(wrong.map((s) => `${s.def}${pointer(s)}`)).toEqual([])
    expect(all.filter((s) => s.open).length).toBeGreaterThanOrEqual(20)
  })

  test('what a client sends is closed, and no shape with an enum is both', () => {
    const both = [...sent].filter((def) => received.has(def) && sites(schema, def).length > 0)
    expect(both).toEqual([])
    const open = [...sent].flatMap((def) => sites(schema, def)).filter((s) => s.open)
    expect(open.map((s) => `${s.def}${pointer(s)}`)).toEqual([])
  })

  for (const site of all.filter((s) => s.open)) {
    test(`${site.def}${pointer(site)}`, () => {
      expect(newerRead(schema, site)).toBeNull()
    })
  }
})
