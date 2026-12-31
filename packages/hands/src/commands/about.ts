/**
 * What the person is asked about a command, beside the agent's own words: the very thing it is of, by what the app calls it, and to whom it goes. It is told apart from the
 * others before they are asked, and the command is of that one after: a list may have moved while they thought.
 */
import { Live } from '@localix-code/program'

import type { App, Thing } from './app.ts'
import { FilePath, thingOf } from './app.ts'
import { Refusal, tell } from './refused.ts'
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
  `${names.join(', ')}${all > names.length ? ` and ${all - names.length} more` : ''}`

const fieldOf = (spec: Wire, code: string): Wire => ({
  want: BY.property,
  form: BY.property,
  key: { type: code },
  from: spec,
})

/** One word an app has for a thing, or a list of them; null, it has none. */
async function wordFor(app: App, spec: Wire, code: string): Promise<Wire> {
  try {
    return await tell(app, 'its name', { command: 'coregetd', direct: fieldOf(spec, code) })
  } catch (error) {
    if (error instanceof Refusal) return null
    throw error
  }
}

/** What a thing is called; one with no name by its number there, where that says something: a chat's is whom it is with. */
async function nameOf(app: App, spec: Wire, kind: Kind | null): Promise<string | null> {
  const own = app.terms.namesOf(kind)
  for (const name of [...NAMES, 'id']) {
    const field = own.includes(name) ? app.terms.field(kind, name) : null
    const said = field === null ? null : await wordFor(app, spec, field.code)
    if (typeof said === 'string' && said.trim() !== '') return quoted(said, NAME)
  }
  return null
}

/** What stands in a letter for each of those it goes to. */
const goesIn = (kind: Kind | null): readonly (readonly [way: string, among: string])[] =>
  (kind?.holds ?? []).flatMap((one) => {
    const [, way] = /^(to|cc|bcc) recipient$/i.exec(one) ?? []
    return way === undefined ? [] : [[way.toLowerCase(), one] as const]
  })

/** Those of one kind that stand in a letter, by their addresses. That there are none has to be the app's own word. */
async function addressesIn(app: App, spec: Wire, said: string): Promise<readonly string[]> {
  const among = app.terms.kind(said)
  const address = among === null ? null : app.terms.field(among, 'address')
  if (among === null || address === null) return []
  const every: Spec = { want: among.code, form: BY.index, key: { ordinal: 'all ' }, from: spec }
  try {
    const all = await tell(app, 'whom it goes to', {
      command: 'coregetd',
      direct: fieldOf(every, address.code),
    })
    return [all].flat().filter((one) => typeof one === 'string')
  } catch (error) {
    if (error instanceof Refusal && error.isNone) return []
    throw error
  }
}

/** Whom a letter goes to, and who sees it beside, every one of them: the agent's words are not the only ones for that. */
async function goesTo(app: App, spec: Wire, kind: Kind | null): Promise<string> {
  const all: string[] = []
  for (const [way, said] of goesIn(kind)) {
    const names = await addressesIn(app, spec, said)
    if (names.length > 0) all.push(` ${way} ${several(names)}`)
  }
  return all.join(',')
}

/** One thing as it stands now: where it is by what does not change, and what it is called, with whom it goes to; null, that was not asked. */
interface One {
  readonly spec: Wire
  readonly kind: Kind | null
  readonly name: string | null
}

async function oneOf(app: App, spec: Wire, kind: Kind | null): Promise<One> {
  const name = await nameOf(app, spec, kind)
  return { spec, kind, name: `${name === null ? '' : ` ${name}`}${await goesTo(app, spec, kind)}` }
}

/** Several: those that are named, but every letter, since each goes to somebody. */
const onesOf = (app: App, all: readonly Wire[], kind: Kind | null): Promise<readonly One[]> =>
  Promise.all(
    all.map(async (spec, at) =>
      at < NAMED || goesIn(kind).length > 0 ? oneOf(app, spec, kind) : { spec, kind, name: null },
    ),
  )

/** Things of an app's as the person is asked about them. */
export interface Told {
  /** As the command is told of them. */
  readonly spec: Wire
  readonly said: string
  readonly ones: readonly One[]
}

/** All of a kind in a person's words: “outgoing messages”. */
const pluralOf = ({ plural }: Kind): string =>
  plural.replaceAll(/(\p{Ll})(\p{Lu})/gu, '$1 $2').toLowerCase()

const whole = ({ kind, name }: One): string => `the ${kind?.said ?? 'thing'}${name ?? ''}`

function listOf(ones: readonly One[], kind: Kind | null): Told {
  const isOfOne = kind !== null && ones.every((one) => one.kind === kind)
  const named = ones.flatMap(({ name }) => (name === null || name === '' ? [] : [name.trim()]))
  const names = isOfOne ? named : ones.filter(({ name }) => name !== null).map(whole)
  const count = isOfOne ? `${ones.length} ${pluralOf(kind)}` : `${ones.length}`
  return {
    spec: ones.map(({ spec }) => spec),
    said: names.length === 0 ? count : `${count}: ${several(names, ones.length)}`,
    ones,
  }
}

export async function toldApart({ app, spec, kind, said }: Thing): Promise<Told> {
  if (!isSpec(spec)) return { spec, said: app.name, ones: [] }
  const found = await tell(app, said, { command: 'coregetd', direct: spec })
  if (Array.isArray(found)) return listOf(await onesOf(app, found, kind), kind)
  // What it answers with is a value, not a thing: it is of the one that it was asked of.
  const one = await oneOf(app, isSpec(found) ? found : spec, kind)
  return { spec: one.spec, said: whole(one), ones: [one] }
}

/** Every one of a list of the app's things as it stands now; null, some of them are none. */
export async function apartOf(all: readonly unknown[]): Promise<Told | null> {
  const things = all.flatMap((one) => (one instanceof Live ? (thingOf(one) ?? []) : []))
  if (things.length === 0 || things.length < all.length) return null
  const told = await Promise.all(things.map((thing) => toldApart(thing)))
  const ones = told.flatMap((each) => each.ones)
  const [first] = told
  if (told.length === 1 && first !== undefined) return { ...first, spec: [first.spec].flat() }
  const kind = ones[0]?.kind ?? null
  return listOf(ones, kind)
}

/** Whether each of them is there still by what it was called, and goes to the same people: they were asked about that. */
export async function isStill(app: App, ones: readonly One[]): Promise<boolean> {
  const now = await Promise.all(
    ones.map(async ({ spec, kind, name }) =>
      name === null ? true : (await oneOf(app, spec, kind)).name === name,
    ),
  )
  return now.every(Boolean)
}

/** What goes with a command, in the words of a question; and as the command is told of it then: the very things that were named. */
export interface Beside {
  readonly said: string
  readonly value: unknown
  readonly ones: readonly One[]
}

/** `live`: how a thing of the app's is held. */
export async function besideTold(
  value: unknown,
  live: (app: App, spec: Spec) => Live,
): Promise<Beside> {
  if (value instanceof Live) {
    const thing = thingOf(value)
    if (thing === undefined) return { said: '…', value, ones: [] }
    const { said, spec, ones } = await toldApart(thing)
    return { said, value: isSpec(spec) ? live(thing.app, spec) : value, ones }
  }
  if (Array.isArray(value)) {
    const all = await Promise.all(value.map((one: unknown) => besideTold(one, live)))
    const names = all.slice(0, NAMED).map(({ said }) => said)
    return {
      said: all.length === 1 ? (names[0] ?? '') : `${all.length}: ${several(names, all.length)}`,
      value: all.map((one) => one.value),
      ones: all.flatMap((one) => one.ones),
    }
  }
  const text =
    typeof value === 'string'
      ? value
      : value instanceof FilePath
        ? value.path
        : (JSON.stringify(value) ?? '')
  return { said: quoted(text), value, ones: [] }
}
