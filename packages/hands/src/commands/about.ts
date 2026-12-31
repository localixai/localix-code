/**
 * What the person is asked about a command, beside the agent's own words: the very thing it is of, by what the app calls it, and to whom it goes. It is told apart from the
 * others before they are asked, and the command is of that one after: a list may have moved while they thought.
 */
import { Live } from '@localix-code/program'

import type { App, Thing } from './app.ts'
import { FilePath, thingOf } from './app.ts'
import { tell } from './refused.ts'
import type { Kind } from './terms.ts'
import { BY, isSpec } from './wire.ts'
import type { Spec, Wire } from './wire.ts'

/** What most apps call the name of a thing by, the likelier first. */
const NAMES = ['name', 'subject', 'summary', 'title'] as const
/** So much of a name, and of what is said to somebody, a question has room for: it is scrolled where it is long, and what is left out is said. */
const NAME = 80
const TEXT = 600
/** So many of several are named. */
const NAMED = 8

const quoted = (words: string, most = TEXT): string => {
  const line = words.replaceAll(/\s+/g, ' ').trim()
  if (line.length <= most) return `“${line}”`
  return `“${line.slice(0, most - 1)}…”${most === TEXT ? ` and ${line.length - most + 1} characters more` : ''}`
}

const several = (names: readonly string[], all = names.length): string =>
  `${names.slice(0, NAMED).join(', ')}${all > NAMED ? ` and ${all - NAMED} more` : ''}`

const fieldOf = (spec: Spec, code: string): Wire => ({
  want: BY.property,
  form: BY.property,
  key: { type: code },
  from: spec,
})

/** One word an app has for a thing, or a list of them; null, it has none. */
async function wordFor(app: App, spec: Spec, code: string): Promise<Wire> {
  return tell(app, 'its name', { command: 'coregetd', direct: fieldOf(spec, code) }).catch(
    () => null,
  )
}

async function nameOf(app: App, spec: Spec, kind: Kind | null): Promise<string | null> {
  const own = app.terms.namesOf(kind)
  for (const name of NAMES) {
    const field = own.includes(name) ? app.terms.field(kind, name) : null
    const said = field === null ? null : await wordFor(app, spec, field.code)
    if (typeof said === 'string' && said.trim() !== '') return quoted(said, NAME)
  }
  return null
}

/** Those of one kind that stand in a letter, by their addresses. */
async function addressesIn(app: App, spec: Spec, said: string): Promise<readonly string[]> {
  const among = app.terms.kind(said)
  const address = among === null ? null : app.terms.field(among, 'address')
  if (among === null || address === null) return []
  const every: Spec = { want: among.code, form: BY.index, key: { ordinal: 'all ' }, from: spec }
  const all = await wordFor(app, every, address.code)
  return [all].flat().filter((one) => typeof one === 'string')
}

/** Whom a letter goes to, and who sees it beside: the agent's words are not the only ones for that. */
async function goesTo(app: App, spec: Spec, kind: Kind | null): Promise<string> {
  const ways = (kind?.holds ?? []).flatMap((one) => {
    const [, way] = /^(to|cc|bcc) recipient$/i.exec(one) ?? []
    return way === undefined ? [] : [[way.toLowerCase(), one] as const]
  })
  const all = await Promise.all(
    ways.map(async ([way, said]) => {
      const names = await addressesIn(app, spec, said)
      return names.length === 0 ? '' : ` ${way} ${several(names)}`
    }),
  )
  return all.filter((part) => part !== '').join(',')
}

/** A thing as it stands now: where it is by what does not change, and what it is called. */
export interface Told {
  readonly spec: Wire
  readonly said: string
}

/** Several of a kind, by what each is called. */
async function manyOf(app: App, all: readonly Wire[], kind: Kind | null): Promise<string> {
  const names = await Promise.all(
    all.slice(0, NAMED).flatMap((one) => (isSpec(one) ? [nameOf(app, one, kind)] : [])),
  )
  const known = names.filter((name) => name !== null)
  const count = `${all.length} of “${kind?.plural ?? 'things'}”`
  return known.length === 0 ? count : `${count}: ${several(known, all.length)}`
}

export async function toldApart({ app, spec, kind, said }: Thing): Promise<Told> {
  if (!isSpec(spec)) return { spec, said: app.name }
  const found = await tell(app, said, { command: 'coregetd', direct: spec })
  const what = kind?.said ?? 'thing'
  if (Array.isArray(found)) return { spec: found, said: await manyOf(app, found, kind) }
  // What it answers with is a value, not a thing: it is of the one that it was asked of.
  const one = isSpec(found) ? found : spec
  const name = await nameOf(app, one, kind)
  return {
    spec: one,
    said: `the ${what}${name === null ? '' : ` ${name}`}${await goesTo(app, one, kind)}`,
  }
}

/** What goes with a command, in the words of a question. */
export async function wordsOf(value: unknown): Promise<string> {
  if (value instanceof Live) {
    const thing = thingOf(value)
    return thing === undefined ? '…' : (await toldApart(thing)).said
  }
  if (typeof value === 'string') return quoted(value)
  if (value instanceof FilePath) return quoted(value.path)
  if (Array.isArray(value)) return listed(value)
  return quoted(JSON.stringify(value) ?? '')
}

/** A list of the program's: how many it is of, and what each is called. */
async function listed(all: readonly unknown[]): Promise<string> {
  const names = await Promise.all(all.slice(0, NAMED).map((one) => wordsOf(one)))
  return all.length === 1 ? (names[0] ?? '') : `${all.length}: ${several(names, all.length)}`
}

/** Every one of a list of the app's things as it stands now; null, some of them are none. */
export async function apartOf(all: readonly unknown[]): Promise<Told | null> {
  const things = all.flatMap((one) => (one instanceof Live ? (thingOf(one) ?? []) : []))
  if (things.length === 0 || things.length < all.length) return null
  const told = await Promise.all(things.map((thing) => toldApart(thing)))
  const names = told.map(({ said }) => said)
  return {
    spec: told.map(({ spec }) => spec),
    said: told.length === 1 ? (names[0] ?? '') : `${told.length}: ${several(names)}`,
  }
}
