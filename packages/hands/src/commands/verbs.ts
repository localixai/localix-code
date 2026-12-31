/**
 * A command of an app's given by a program: `mail.send(letter)` or `letter.send()`, what goes with it by name. What changes something is told to
 * the run as an act of any other kind, and waits for the person's yes where the program asks for it.
 */
import { Live } from '@localix-code/program'

import { asksIn } from '../asks.ts'
import type { App, Thing } from './app.ts'
import { FilePath, isOfNone, thingOf } from './app.ts'
import { apartOf, besideTold, isStill, toldApart } from './about.ts'
import type { Told } from './about.ts'
import { isGrave, LOOKS, mayBeGiven, mayBeMade } from './gate.ts'
import { Refusal, tell } from './refused.ts'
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

type Lives = (app: App, spec: Spec) => Live

/** A command as the person is asked about it: in words, and of the very things those name. */
interface Asked {
  readonly said: string
  readonly sent: Wire | undefined
  readonly rest: Named
  readonly ones: Told['ones']
}

async function askedAbout(
  order: Order,
  { direct, rest }: { readonly direct: unknown; readonly rest: Named },
  live: Lives,
): Promise<Asked> {
  const { app, verb, of } = order
  const thing = of ?? (direct instanceof Live ? thingOf(direct) : undefined)
  const all = Array.isArray(direct) ? await apartOf(direct) : null
  const apart = thing === undefined ? all : await toldApart(thing)
  const about = apart?.said ?? (direct === undefined ? '' : (await besideTold(direct, live)).said)
  const beside: string[] = []
  const known: Record<string, unknown> = {}
  const ones = [...(apart?.ones ?? [])]
  for (const [name, value] of Object.entries(rest)) {
    const told = await besideTold(value, live)
    beside.push(`${name} ${told.said}`)
    known[name] = told.value
    ones.push(...told.ones)
  }
  const said = [verb.said, about, beside.join(', ')].filter((part) => part !== '').join(' ')
  const sent = apart?.spec ?? directTo(order, direct)
  return { said: `${said} in ${app.name}`, sent, rest: known, ones }
}

/** What the person is asked before one that cannot be taken back, though the program asks nothing in that line: whether this is what they have just said yes to. */
function borneOut({ app, verb }: Order): string {
  const agreed = app.acts.agreed()
  if (agreed !== null) return agreed
  throw new Error(
    `\`${verb.name}\` waits for the person's yes, each time: ${verb.name}({ asks: 'the question to them' }); of many, of all at once: Application('${app.name}').${verb.name}(list, { asks: '…' })`,
  )
}

/** What was named has changed while they thought: what they said yes to is no more. */
export const CHANGED =
  'what the person was asked about has changed meanwhile: nothing was done. Look at it again, and ask them anew'

/** What goes with a command, by its app's names, and where each thing of the app's stands. */
const besideOf = (rest: Named) =>
  Object.entries(rest).map(
    ([name, value]) =>
      [keyOf(name), value, value instanceof Live ? thingOf(value)?.said : undefined] as const,
  )

/** One command given; what it came to. `live`: how a thing of the app's is held. */
export async function run(order: Order, live: Lives): Promise<unknown> {
  const { app, verb, of } = order
  mayBeGiven(app, verb)
  if (of !== null && isOfNone(of)) throw new Error('there are none of them: nothing was done')
  const { direct, given } = partsOf(order)
  const { asks, rest } = asksIn(given, verb.name)
  // What goes with it is worked out before anybody is asked: what is wrong with it is no question.
  const plain = fieldsTo(app, verb, rest)
  const question = asks ?? (isGrave(verb, besideOf(rest)) ? borneOut(order) : null)
  const asked = question === null ? null : await askedAbout(order, { direct, rest }, live)
  const sent = asked === null ? directTo(order, direct) : asked.sent
  const fields = asked === null ? plain : fieldsTo(app, verb, asked.rest)
  const about = of?.said ?? app.name
  const command = (one: Wire | undefined) => ({
    command: verb.code,
    ...(one === undefined ? {} : { direct: one }),
    fields,
  })
  const work = async (one: () => void): Promise<Wire> => {
    if (asked !== null && !(await isStill(app, asked.ones))) throw new Error(CHANGED)
    if (asked === null || !Array.isArray(sent)) return tell(app, about, command(sent), verb.said)
    // Several that were told apart are done one by one, each once: not every app takes a list of them.
    const each = new Map((sent as readonly Wire[]).map((which) => [JSON.stringify(which), which]))
    const all: Wire[] = []
    for (const which of each.values()) {
      all.push(
        await tell(app, about, command(which), verb.said).catch((error: unknown) => {
          throw all.length === 0 || !(error instanceof Refusal)
            ? error
            : new Error(
                `${all.length} of ${each.size} were done, and the next was not: ${error.message}`,
                {
                  cause: error,
                },
              )
        }),
      )
      one()
    }
    return all
  }
  const answer = LOOKS.has(verb.code)
    ? await work(() => undefined)
    : await app.acts.doing(asked?.said ?? `${verb.said} in ${app.name}`, question, work)
  return isSpec(answer) ? live(app, answer) : valueOf(app, answer, (spec) => live(app, spec))
}
