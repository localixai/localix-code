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
/** So much of a text a question has room for. */
const SHOWN = 80
/** So many of those it goes to are named. */
const NAMED = 5

const quoted = (words: string): string => {
  const line = words.replaceAll(/\s+/g, ' ').trim()
  return `“${line.length > SHOWN ? `${line.slice(0, SHOWN - 1)}…` : line}”`
}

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
    if (typeof said === 'string' && said.trim() !== '') return quoted(said)
  }
  return null
}

/** Whom a letter goes to: the agent's words are not the only ones for that. */
async function goesTo(app: App, spec: Spec, kind: Kind | null): Promise<string> {
  const to = kind?.holds.find((one) => /^to recipient$/i.test(one))
  const among = to === undefined ? null : app.terms.kind(to)
  const address = among === null ? null : app.terms.field(among, 'address')
  if (among === null || address === null) return ''
  const every: Spec = { want: among.code, form: BY.index, key: { ordinal: 'all ' }, from: spec }
  const all = await wordFor(app, every, address.code)
  const names = Array.isArray(all) ? all.filter((one) => typeof one === 'string') : []
  if (names.length === 0) return ''
  const more = names.length > NAMED ? ` and ${names.length - NAMED} more` : ''
  return ` to ${names.slice(0, NAMED).join(', ')}${more}`
}

/** A thing as it stands now: where it is by what does not change, and what it is called. */
export interface Told {
  readonly spec: Wire
  readonly said: string
}

export async function toldApart({ app, spec, kind, said }: Thing): Promise<Told> {
  if (!isSpec(spec)) return { spec, said: app.name }
  const found = await tell(app, said, { command: 'coregetd', direct: spec })
  const what = kind?.said ?? 'thing'
  if (Array.isArray(found))
    return { spec: found, said: `${found.length} of “${kind?.plural ?? what}”` }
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
  return quoted(JSON.stringify(value) ?? '')
}
