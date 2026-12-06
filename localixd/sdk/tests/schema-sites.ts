/**
 * The daemon's extension schema (`crates/contracts/tests/fixtures/ai.localix.schema.json`) read
 * for `forward.test.ts`: which shapes a client receives and which it sends, every string enum and
 * tagged union of a shape with the place it stands at in a value and whether it is open (ACP's
 * `other` fallback), and a small value of a shape. The same walk as the daemon's own test,
 * `crates/contracts/tests/schema/sites.rs`.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** A node of the schema. */
export type Node = { readonly [keyword: string]: unknown }

export const SCHEMA_PATH = join(
  import.meta.dir,
  '../../crates/contracts/tests/fixtures/ai.localix.schema.json',
)

/** The schema, its `$defs` by name. */
export interface Schema {
  readonly defs: Readonly<Record<string, Node>>
  readonly doc: Node
}

export function readSchema(): Schema {
  const doc = JSON.parse(readFileSync(SCHEMA_PATH, 'utf8')) as Node
  return { doc, defs: doc['$defs'] as Record<string, Node> }
}

/** One step from a value to a place in it: a field, each item, each map value, the map's keys. */
export type Step =
  | { readonly field: string }
  | { readonly each: 'item' | 'value' }
  | { readonly key: true }

/** A string enum or a tagged union of a shape. */
export interface Site {
  readonly def: string
  readonly at: readonly Step[]
  readonly open: boolean
  /** What a newer daemon could send there. */
  readonly future: unknown
}

/** The value a newer daemon is made to send. */
export const FUTURE = 'future-value'

export function pointer(site: Site): string {
  return site.at.map((s) => ('field' in s ? `/${s.field}` : 'key' in s ? '/<key>' : '/*')).join('')
}

const nodes = (value: unknown): readonly Node[] => (Array.isArray(value) ? (value as Node[]) : [])
const alternatives = (node: Node) => nodes(node['anyOf'] ?? node['oneOf'])
const isOther = (node: Node) => node['title'] === 'other'
const props = (node: Node) => (node['properties'] ?? {}) as Readonly<Record<string, Node>>

/** Whether `node` is a string enum, and whether open; `null` when it is none. */
function stringEnum(node: Node): boolean | null {
  const values = node['enum']
  if (Array.isArray(values) && values.every((v) => typeof v === 'string')) return false
  const all = alternatives(node)
  const known = all.filter((a) => !isOther(a))
  const others = all.filter(isOther)
  const strings = known.length > 0 && known.every((a) => typeof a['const'] === 'string')
  return strings && others.every((a) => a['type'] === 'string') ? others.length > 0 : null
}

/** The field a union of objects names its kind by, when it is one. */
function tagOf(node: Node): string | null {
  const known = alternatives(node).filter((a) => !isOther(a))
  const first = known[0]
  if (first === undefined) return null
  const tag = Object.entries(props(first)).find(([, f]) => typeof f['const'] === 'string')?.[0]
  if (tag === undefined) return null
  return known.every((a) => typeof props(a)[tag]?.['const'] === 'string') ? tag : null
}

/** Every site of the shape `def`, its references not followed. */
export function sites(schema: Schema, def: string): Site[] {
  const found: Site[] = []
  const walk = (node: Node, at: Step[]): void => {
    const open = stringEnum(node)
    if (open !== null) {
      found.push({ def, at, open, future: FUTURE })
      return
    }
    const tag = tagOf(node)
    if (tag !== null) {
      const future = { [tag]: FUTURE, zzFuture: 1 }
      found.push({ def, at, open: alternatives(node).some(isOther), future })
    }
    for (const [name, field] of Object.entries(props(node))) walk(field, [...at, { field: name }])
    const inner: [string, Step][] = [
      ['items', { each: 'item' }],
      ['additionalProperties', { each: 'value' }],
      ['propertyNames', { key: true }],
    ]
    for (const [keyword, step] of inner) {
      const next = node[keyword]
      if (typeof next === 'object' && next !== null) walk(next as Node, [...at, step])
    }
    for (const alternative of alternatives(node)) if (!isOther(alternative)) walk(alternative, at)
  }
  const root = schema.defs[def]
  if (root !== undefined) walk(root, [])
  return found
}

const named = (reference: unknown) => String(reference).replace('#/$defs/', '')

/** Whether a type an `x-meta` place names is one a client sends: an ACP request, its capabilities. */
const byClient = (name: string) => name.endsWith('Request') || name === 'ClientCapabilities'

/** The shapes a client receives and those it sends, each with every shape it refers to. */
export function sides(schema: Schema): { received: Set<string>; sent: Set<string> } {
  const received: string[] = []
  const sent: string[] = []
  const methods = schema.doc['x-methods'] as Record<string, Record<string, Node>>
  for (const entry of Object.values(methods['agent'] ?? {})) {
    sent.push(named(entry['request']))
    received.push(named(entry['result']))
  }
  for (const entry of Object.values(methods['client'] ?? {})) {
    if (entry['request'] === undefined) {
      received.push(named(entry['notification']))
    } else {
      received.push(named(entry['request']))
      sent.push(named(entry['result']))
    }
  }
  for (const entry of Object.values(schema.doc['x-errors'] as Record<string, Node>)) {
    received.push(named((entry['data'] as Node)['$ref']))
  }
  for (const places of Object.values(schema.doc['x-meta'] as Record<string, Node[]>)) {
    for (const place of places) {
      const side = (place['in'] as string[]).every(byClient) ? sent : received
      side.push(named((place['schema'] as Node)['$ref']))
    }
  }
  return { received: reach(schema, received), sent: reach(schema, sent) }
}

function reach(schema: Schema, roots: string[]): Set<string> {
  const seen = new Set<string>()
  const left = [...roots]
  for (let def = left.pop(); def !== undefined; def = left.pop()) {
    if (seen.has(def)) continue
    seen.add(def)
    JSON.stringify(schema.defs[def], (key, value: unknown) => {
      if (key === '$ref') left.push(named(value))
      return value
    })
  }
  return seen
}
