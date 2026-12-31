/**
 * A command of an app's given by a program: `mail.send(letter)` or `letter.send()`, what goes with it by name. What changes something is told to
 * the run as an act of any other kind, and waits for the person's yes where the program asks for it.
 */
import { Live } from '@localix-code/program'

import { asksIn } from '../asks.ts'
import type { App, Thing } from './app.ts'
import { FilePath, thingOf } from './app.ts'
import { apartOf, toldApart, wordsOf } from './about.ts'
import { isGrave, LOOKS, mayBeGiven, mayBeMade } from './gate.ts'
import { tell } from './refused.ts'
import type { Field, Kind, Verb } from './terms.ts'
import { keyOf } from './terms.ts'
import { recordTo, valueOf, wireOf } from './told.ts'
import { isSpec } from './wire.ts'
import type { Spec, Wire } from './wire.ts'

type Named = Readonly<Record<string, unknown>>
const isNamed = (value: unknown): value is Named =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  !(value instanceof Live) &&
  !(value instanceof Date) &&
  !(value instanceof FilePath)

const any = (name: string, code: string, type = 'any'): Field => ({
  name,
  said: name,
  code,
  type: [type],
  list: false,
  fixed: false,
  optional: true,
})

const common = (
  said: string,
  code: string,
  direct: boolean,
  ...fields: readonly Field[]
): Verb => ({
  name: said,
  said,
  code,
  direct: direct ? any('direct', '----') : null,
  fields: new Map(fields.map((field) => [keyOf(field.name), field])),
})

/** What something new is of, where it is put, and what it is told by. */
const KIND = 'kocl'
const PLACE = 'insh'
const FIELDS = 'prdt'

/** What every app is told in the same words, though not every one says that it takes them. */
const COMMON: ReadonlyMap<string, Verb> = new Map(
  [
    common(
      'make',
      'corecrel',
      false,
      any('new', 'kocl', 'type'),
      any('at', 'insh'),
      any('withData', 'data'),
      any('withProperties', 'prdt'),
    ),
    common('delete', 'coredelo', true),
    common('duplicate', 'coreclon', true, any('to', 'insh'), any('withProperties', 'prdt')),
    common('move', 'coremove', true, any('to', 'insh')),
    common('open', 'aevtodoc', true),
    common('close', 'coreclos', true),
    common('save', 'coresave', true),
    common('quit', 'aevtquit', false),
  ].map((one) => [one.name, one]),
)

export const verbOf = (app: App, name: string): Verb | null =>
  app.terms.verb(name) ?? COMMON.get(keyOf(name)) ?? null

/** Where something new is put: at the end of all there are, or in the one thing that is named. */
const placeTo = (app: App, value: unknown): Wire => {
  const thing = value instanceof Live ? thingOf(value) : undefined
  if (thing === undefined) return wireOf(app, value, { type: ['location specifier'] })
  return thing.many === null ? thing.spec : { place: 'end ', of: thing.spec }
}

/** The kind that something new is to be of. */
function kindTo({ name, terms }: App, value: unknown): Kind {
  const kind = typeof value === 'string' ? terms.kind(value) : null
  if (kind === null) throw new Error(`${name} has no kind of thing called ${JSON.stringify(value)}`)
  mayBeMade(kind)
  return kind
}

/** What goes with a command, by the app's codes. */
function fieldsTo(app: App, { said, fields }: Verb, given: Named): Readonly<Record<string, Wire>> {
  let kind: Kind | null = null
  const all: Record<string, Wire> = {}
  for (const [name, value] of Object.entries(given)) {
    const field = fields.get(keyOf(name))
    if (field === undefined) {
      const takes = [...fields.values()].map((one) => one.name).join(', ')
      throw new Error(
        `\`${said}\` takes ${takes === '' ? 'nothing beside' : takes}, not \`${name}\``,
      )
    }
    if (field.code === KIND) {
      kind = kindTo(app, value)
      all[KIND] = { type: kind.code }
      continue
    }
    if (field.code === PLACE) all[PLACE] = placeTo(app, value)
    else if (field.code === FIELDS && isNamed(value)) all[FIELDS] = recordTo(app, value, kind)
    else all[field.code] = wireOf(app, value, field)
  }
  return all
}

/** One command as a program gives it: what of, where it stands after a thing, and what it is told. */
export interface Order {
  readonly app: App
  readonly verb: Verb
  /** The thing it is a command of; null, it is the app's. */
  readonly of: Thing | null
  readonly args: readonly unknown[]
}

/** What a command is of, and what goes with it. What it is of stands first; one that is of nothing, or may be, is told only what goes with it. */
function partsOf({ verb, of, args }: Order): { readonly direct?: unknown; readonly given: Named } {
  const [first] = args
  const isAlone = of !== null || verb.direct === null || (args.length === 1 && isNamed(first))
  const [direct, given, ...others] = isAlone ? [undefined, ...args] : args
  if ((given !== undefined && !isNamed(given)) || others.length > 0) {
    const takes = [...verb.fields.values()].map(({ name }) => name).join(', ')
    throw new Error(`what goes with \`${verb.name}\` is told by name, all in one: { ${takes} }`)
  }
  return { ...(isAlone ? {} : { direct }), given: given ?? {} }
}

/** What the command is of as the app is told it; undefined, it is of the app. */
function directTo({ app, verb, of }: Order, direct: unknown): Wire | undefined {
  if (of !== null) return of.spec ?? undefined
  return direct === undefined ? undefined : wireOf(app, direct, verb.direct ?? { type: ['any'] })
}

/** The command in the words of a question, and of the very thing it is of. */
async function askedAbout(
  order: Order,
  { direct, rest }: { readonly direct: unknown; readonly rest: Named },
): Promise<{ readonly said: string; readonly sent: Wire | undefined }> {
  const { app, verb, of } = order
  const thing = of ?? (direct instanceof Live ? thingOf(direct) : undefined)
  const all = Array.isArray(direct) ? await apartOf(direct) : null
  const apart = thing === undefined ? all : await toldApart(thing)
  const about = apart?.said ?? (direct === undefined ? '' : await wordsOf(direct))
  const beside: string[] = []
  for (const [name, value] of Object.entries(rest)) beside.push(`${name} ${await wordsOf(value)}`)
  const said = [verb.said, about, beside.join(', ')].filter((part) => part !== '').join(' ')
  return { said: `${said} in ${app.name}`, sent: apart?.spec ?? directTo(order, direct) }
}

/** What the person is asked before one that cannot be taken back, though the program asks nothing in that line: whether what follows is what they have said yes to. They are asked it
 *  once for all such commands of an app; null, they have been. */
function borneOut({ app, verb }: Order): { readonly asks: string; readonly holds: string } | null {
  const holds = `${verb.said} in ${app.name}`
  const agreed = app.acts.agreed()
  if (agreed === null)
    throw new Error(
      `\`${verb.name}\` waits for the person's yes: ${verb.name}({ asks: 'the question to them' }); of many, of all at once: Application('${app.name}').${verb.name}(list, { asks: '…' })`,
    )
  return app.acts.granted.has(holds) ? null : { asks: agreed, holds }
}

/** What goes with a command, by its app's names, and where each thing of the app's stands. */
const besideOf = (rest: Named) =>
  Object.entries(rest).map(
    ([name, value]) =>
      [keyOf(name), value, value instanceof Live ? thingOf(value)?.said : undefined] as const,
  )

/** One command given; what it came to. `live`: how a thing of the app's is held. */
export async function run(order: Order, live: (app: App, spec: Spec) => Live): Promise<unknown> {
  const { app, verb, of } = order
  mayBeGiven(app, verb)
  const { direct, given } = partsOf(order)
  const { asks, rest } = asksIn(given, verb.name)
  const borne = asks === null && isGrave(verb, besideOf(rest)) ? borneOut(order) : null
  // What goes with it is worked out before anybody is asked: what is wrong with it is no question.
  const fields = fieldsTo(app, verb, rest)
  const question = asks ?? borne?.asks ?? null
  const { said, sent } =
    question === null
      ? { said: `${verb.said} in ${app.name}`, sent: directTo(order, direct) }
      : await askedAbout(order, { direct, rest })
  const about = of?.said ?? app.name
  const command = (one: Wire | undefined) => ({
    command: verb.code,
    ...(one === undefined ? {} : { direct: one }),
    fields,
  })
  const work = async (): Promise<Wire> => {
    // Several that were told apart are done one by one: not every app takes a list of them.
    if (question === null || !Array.isArray(sent)) return tell(app, about, command(sent), verb.said)
    const all: Wire[] = []
    for (const one of sent as readonly Wire[])
      all.push(await tell(app, about, command(one), verb.said))
    return all
  }
  const answer = LOOKS.has(verb.code)
    ? await work()
    : await app.acts.doing(borne === null ? said : `${said}, and all that follow`, question, work)
  if (borne !== null) app.acts.granted.add(borne.holds)
  return isSpec(answer) ? live(app, answer) : valueOf(app, answer, (spec) => live(app, spec))
}
