/**
 * The things of an app as a program goes from one to the next, `mail.inbox.messages[0].subject()`: each is where it is and nothing more, until it is called, and then
 * the app says what it holds. All of a kind answer at once: what they are told by is asked of every one of them in one trip.
 */
import { isOfLists, Live, toldOf } from '@localix-code/program'

import type { App, Thing } from './app.ts'
import { asksOf } from '../asks.ts'
import { isStill, toldApart } from './about.ts'
import { insideOf, known, rootOf } from './app.ts'
import { add, made } from './fresh.ts'
import { doesAway, mayBeRead, mayBeSet } from './gate.ts'
import { helpOf } from './help.ts'
import { direct, looked } from './looked.ts'
import { Refusal, tell } from './refused.ts'
import type { Kind } from './terms.ts'
import { testOf } from './tests.ts'
import { saidOf, valueOf, wireOf } from './told.ts'
import { CHANGED, run, verbOf } from './verbs.ts'
import { BY, isSpec } from './wire.ts'
import type { Spec, Wire } from './wire.ts'

type Way = (...args: readonly unknown[]) => unknown

/** A thing as a program holds it. */
function liveOf(held: Thing): Live {
  const { app, kind, many, field, said } = held
  /** It may have been named in a program before: what is done with it is told to the run that does it. */
  const thing = (): Thing => ({ ...held, app: app.now() })
  const part = (name: string, isValue: boolean): unknown =>
    partOf(thing(), name) ??
    // Of several, one by its name.
    (isValue && many !== null ? named(held, name) : undefined)
  const reach = {
    told: said,
    part: (name: string, isValue: boolean) => {
      const found = part(name, isValue)
      if (typeof found !== 'function') return found
      // What a program keeps of a thing, `const read = note.body.get`, is done by the run that calls it, and by its leave alone.
      return (...args: readonly unknown[]) => (part(name, isValue) as Way)(...args)
    },
    lacks: (name: string) => app.terms.lacks(kind, name),
    call: () => valued(thing()),
    put: (name: string, value: unknown) =>
      held.spec === null && FLAGS.has(name) ? undefined : set(fieldOf(thing(), name), value),
  }
  const isValue = field !== null && kind === null
  const isSeveral = many !== null || field !== null
  const whole = { ...reach, isValue, ...(isSeveral ? { each: () => all(thing()) } : {}) }
  return known(new Live(whole), held)
}

/** One that the app has answered with. */
const answered = (app: App, spec: Spec): Live =>
  liveOf({
    app,
    spec,
    kind: app.terms.kindOf(spec.want),
    many: null,
    field: null,
    said: saidOf(app, spec),
  })

/** Whether it is of several: they answer with a list, whichever of what they are told by is asked for. */
const isOfMany = ({ many, of }: Thing): boolean =>
  many !== null || (of !== undefined && isOfMany(of))

/** What the app says it is, or holds. */
async function valued(thing: Thing): Promise<unknown> {
  const { app, field } = thing
  const isMany = isOfMany(thing)
  if (thing.spec === null) return liveOf(thing)
  if (field !== null) mayBeRead(field)
  try {
    const wire = await looked(thing)
    const kind = field === null ? null : app.terms.kind(field.type[0] ?? '')
    const value = valueOf(app, wire, (spec) => answered(app, spec), kind)
    if (Array.isArray(value)) return value
    // What it calls a list is one, though it answers with a thing alone, or with nothing.
    if (field?.list === true) return value === null ? [] : [value]
    return isMany ? [value] : value
  } catch (error) {
    // Of every one there are none.
    if (isMany && error instanceof Refusal && error.isNone) return []
    throw error
  }
}

async function all(thing: Thing): Promise<readonly unknown[]> {
  const value = await valued(thing)
  if (Array.isArray(value)) return value
  // What is chosen in an app is a list by its words, and where that is one thing, or none, some answer with no list.
  if (thing.kind !== null && (value === null || value instanceof Live))
    return value === null ? [] : [value]
  throw new TypeError(`${thing.said} is no list`)
}

/** What a thing is told by, or, of every one of a kind, what each of them is. */
function fieldOf(of: Thing, name: string): Thing {
  const { app, spec, kind, said } = of
  const field = app.terms.field(kind, name)
  if (field === null) throw new TypeError(app.terms.lacks(kind, name))
  return {
    app,
    spec: { want: BY.property, form: BY.property, key: { type: field.code }, from: spec },
    kind: app.terms.kind(field.type[0] ?? ''),
    many: null,
    field,
    of,
    said: `${said}.${field.name}`,
  }
}

async function set(thing: Thing, value: unknown, asks: string | null = null): Promise<void> {
  const { app, field, said, of } = thing
  if (field === null) throw new TypeError(`${said} is a thing, and not set`)
  mayBeSet(field, of?.kind ?? null)
  const data = wireOf(app, value, field)
  const isAway = doesAway(field, value)
  const question = asks ?? (isAway ? app.acts.agreed() : null)
  if (isAway && question === null)
    throw new Error(
      `\`${field.name}\` set so does away with it, and waits for the person's yes: ${field.name}.set(${toldOf(value)}, { asks: 'the question to them' })`,
    )
  const apart = question === null || of === undefined ? null : await toldApart(of)
  const { spec } = thing
  const places =
    apart === null || !isSpec(spec)
      ? [direct(thing)]
      : [apart.spec].flat().map((from) => ({ direct: { ...spec, from } }))
  const what = apart === null ? said : `the ${field.said} of ${apart.said} in ${app.name}`
  await app.acts.doing(`set ${what}`, question, async () => {
    if (apart !== null && !(await isStill(app, apart.ones))) throw new Error(CHANGED)
    for (const where of places)
      await tell(app, said, { command: 'coresetd', ...where, fields: { data } })
  })
}

/** Refuses what a function of ours is told beside what it takes: a question to the person that nobody read would not be put. */
function only(name: string, given: readonly unknown[], most: number): void {
  if (given.length > most)
    throw new Error(
      `\`${name}\` is told ${most === 0 ? 'nothing' : 'one thing'}, and the question beside it as { asks: '…' }`,
    )
}

/** Every thing of a kind that stands in another. */
const every = (of: Thing, kind: Kind): Thing => ({
  app: of.app,
  spec: { want: kind.code, form: BY.index, key: { ordinal: 'all ' }, from: of.spec },
  kind,
  many: { within: of.spec },
  field: null,
  said: `${of.said}.${kind.plural}`,
})

/** One of them, by how it is told from the others. */
const one = (of: Thing, form: string, key: Wire, said: string): Live =>
  liveOf({
    ...of,
    spec: { want: of.kind?.code ?? '', form, key, from: insideOf(of) },
    many: null,
    said: `${of.said}${said}`,
  })

const named = (of: Thing, name: string): Live =>
  one(of, BY.name, name, `.byName(${JSON.stringify(name)})`)

const nth = (of: Thing, at: number): Live =>
  one(of, BY.index, at < 0 ? at : at + 1, at < 0 ? `.at(${at})` : `[${at}]`)

/** Those a test or a range leaves: what is counted in them is counted in it. */
const some = (of: Thing, form: string, key: Wire, said: string): Live => {
  const spec: Wire = { want: of.kind?.code ?? '', form, key, from: insideOf(of) }
  return liveOf({ ...of, spec, many: { within: spec }, said: `${of.said}${said}` })
}

async function count(thing: Thing): Promise<number> {
  const { app, kind, many, said } = thing
  const isEvery = many !== null && many.within !== thing.spec
  if (isEvery && kind !== null) {
    const within = many.within
    const answer = await tell(app, said, {
      command: 'corecnte',
      ...(within === null ? {} : { direct: within }),
      fields: { kocl: { type: kind.code } },
    }).catch(() => null)
    if (typeof answer === 'number') return answer
  }
  return (await all(thing)).length
}

/** So many of them as a list's `slice` would leave. */
async function slice(thing: Thing, from = 0, to = Number.POSITIVE_INFINITY): Promise<unknown> {
  const size = await count(thing)
  const at = (end: number) => (end < 0 ? Math.max(0, size + end) : Math.min(size, end))
  const [first, last] = [at(from), at(to)]
  if (first >= last) return []
  const place = (index: number): Wire => ({
    want: thing.kind?.code ?? '',
    form: BY.index,
    key: index,
    from: { whole: true },
  })
  return some(
    thing,
    BY.range,
    { range: [place(first + 1), place(last)] },
    `.slice(${first}, ${last})`,
  )
}

/** Several fields of each at once, a thing for each: one trip a field, however many there are. */
async function pick(thing: Thing, names: readonly unknown[]): Promise<unknown> {
  if (names.length === 0 || !names.every((name) => typeof name === 'string'))
    throw new Error("`pick` is told what of each is meant: pick('subject', 'sender')")
  const fields = names.map((name) => fieldOf(thing, name))
  // What may not be told is said before any of them is asked for.
  for (const { field } of fields) if (field !== null) mayBeRead(field)
  const columns: (readonly [string, unknown])[] = []
  for (const [at, field] of fields.entries()) columns.push([names[at] ?? '', await valued(field)])
  if (thing.many === null) return Object.fromEntries(columns)
  const lists = columns.map(([name, value]) => [name, value as readonly unknown[]] as const)
  const most = Math.max(...lists.map(([, list]) => list.length))
  if (lists.some(([, list]) => list.length !== most))
    throw new Error(`not every one of ${thing.said} has each of these: ask them one by one`)
  return Array.from({ length: most }, (_, at) =>
    Object.fromEntries(lists.map(([name, list]) => [name, list[at]])),
  )
}

const exists = async (thing: Thing): Promise<boolean> => {
  if (thing.many !== null) return (await count(thing)) > 0
  try {
    return (await tell(thing.app, thing.said, { command: 'coredoex', ...direct(thing) })) === true
  } catch (error) {
    if (error instanceof Refusal && error.isNone) return false
    throw error
  }
}

/** What every one of a kind takes beside its own. */
const OF_MANY: Readonly<Record<string, (thing: Thing) => unknown>> = {
  at: (thing) => (at: unknown) => nth(thing, Number(at)),
  byName: (thing) => (name: unknown) => named(thing, String(name)),
  byId: (thing) => (id: unknown) => one(thing, BY.id, id as Wire, `.byId(${JSON.stringify(id)})`),
  first: (thing) => nth(thing, 0),
  last: (thing) => nth(thing, -1),
  whose: (thing) => (test: unknown) =>
    some(thing, BY.test, testOf(thing.app, thing.kind, test), `.whose(${JSON.stringify(test)})`),
  where: (thing) => OF_MANY['whose']?.(thing),
  length: (thing) => count(thing),
  count: (thing) => () => count(thing),
  // What a test has left the app may not count off: it is taken as a list then.
  slice: (thing) =>
    thing.many?.within === thing.spec
      ? undefined
      : (from?: unknown, to?: unknown) =>
          slice(thing, Number(from ?? 0), to === undefined ? undefined : Number(to)),
  push:
    (thing) =>
    (added: unknown, how?: unknown, ...others: readonly unknown[]) => {
      only('push', others, 0)
      return add(liveOf(thing), added, asksOf(how, 'push'))
    },
}

/** What a thing takes beside its own, whatever it is. */
const OF_ANY: Readonly<Record<string, (thing: Thing) => unknown>> = {
  get: (thing) => () => valued(thing),
  set:
    (thing) =>
    (value: unknown, how?: unknown, ...others: readonly unknown[]) => {
      only('set', others, 0)
      return set(thing, value, asksOf(how, 'set'))
    },
  exists: (thing) => () => exists(thing),
  pick:
    (thing) =>
    (...names: readonly unknown[]) =>
      pick(thing, names),
  help: (thing) => (about?: unknown) => helpOf(thing, about),
}

/** What the app itself takes beside. */
const OF_APP: Readonly<Record<string, (thing: Thing) => unknown>> = {
  activate:
    ({ app }) =>
    () =>
      app.acts.shows(app.name),
  running:
    ({ app }) =>
    () => {
      app.acts.goesOn()
      return app.port.runs(app.id)
    },
}

/** What the system's own scripts set of an app before they begin, and is nothing of the app's: it changes nothing here. */
const FLAGS: ReadonlySet<string> = new Set([
  'includeStandardAdditions',
  'strictCommandScope',
  'strictParameterType',
  'strictPropertyScope',
])

/** What stands by a name in several things. */
function partOfMany(thing: Thing, name: string): unknown {
  if (thing.many === null) return undefined
  if (/^\d+$/.test(name)) return nth(thing, Number(name))
  return Object.hasOwn(OF_MANY, name) ? OF_MANY[name]?.(thing) : undefined
}

/** What stands by a name in the app itself; a kind in capitals makes one of it. */
function partOfApp(thing: Thing, name: string): unknown {
  const { app, spec } = thing
  if (spec !== null) return undefined
  if (Object.hasOwn(OF_APP, name)) return OF_APP[name]?.(thing)
  const fresh = /^\p{Lu}/u.test(name) ? app.terms.kind(name) : null
  return fresh === null ? undefined : (fields?: unknown) => made(thing, fresh, fields, answered)
}

/** What the app's own words have by a name: what a thing is told by, or what stands in it. */
function partOfOwn(thing: Thing, name: string): unknown {
  const { app, kind } = thing
  const { terms } = app
  const field = terms.field(kind, name)
  if (field !== null && terms.namesOf(kind).includes(field.name))
    return liveOf(fieldOf(thing, name))
  const inside =
    Object.hasOwn(OF_ANY, name) || terms.verb(name) !== null ? null : terms.inside(kind, name)
  return inside === null ? undefined : liveOf(every(thing, inside))
}

/** What may be done with any thing: what every one takes, and the app's commands. */
function partOfAny(thing: Thing, name: string): unknown {
  const { app, spec } = thing
  if (Object.hasOwn(OF_ANY, name)) return OF_ANY[name]?.(thing)
  // Of several a list's own way is meant, though the app has a command called the same.
  const verb = thing.many !== null && isOfLists(name) ? null : verbOf(app, name)
  if (verb === null) return undefined
  return (...args: readonly unknown[]) =>
    run({ app, verb, of: spec === null ? null : thing, args }, answered)
}

/** One of the things a property is, or how many they are, where the program has not called it: `mail.selection[0]`. */
function partOfList(thing: Thing, name: string): Promise<unknown> | undefined {
  if (thing.field === null) return undefined
  if (/^\d+$/.test(name)) return all(thing).then((list) => list[Number(name)])
  return name === 'length' ? all(thing).then((list) => list.length) : undefined
}

/** What stands by a name in a thing; undefined, nothing. */
const partOf = (thing: Thing, name: string): unknown =>
  partOfMany(thing, name) ??
  partOfApp(thing, name) ??
  partOfOwn(thing, name) ??
  partOfAny(thing, name) ??
  // An app may leave out of its words for a kind what others of it have.
  (thing.app.terms.field(thing.kind, name) === null
    ? partOfList(thing, name)
    : liveOf(fieldOf(thing, name)))

/** The app as a program begins with it. */
export const appOf = (app: App): Live => liveOf(rootOf(app))
