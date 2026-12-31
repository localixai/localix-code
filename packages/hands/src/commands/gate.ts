/**
 * What no app is told from here, whatever words it has for it, and what waits for the person's yes whether the program asks for one or not. A command is told by what it is of and by
 * all that goes with it: what runs a line of the shell or a script in somebody's page is that by its own name, by a field's, or by what is put into a property.
 */
import type { App } from './app.ts'
import type { Field, Kind, Verb } from './terms.ts'
import { BY, isSpec } from './wire.ts'
import type { Command, Spec, Wire } from './wire.ts'

/** What only looks: it is done with no word to anybody. */
export const LOOKS: ReadonlySet<string> = new Set(['coregetd', 'corecnte', 'coredoex', 'coredsiz'])

/** What runs what it is told: a line of the shell, a program, a script in somebody's page, whatever a rule of the person's does. */
const RUNS =
  /\b(?:scripts?|javascript|applescript|jxa|shell|unix)\b|\b(?:run|execute|evaluate)\b.*\b(?:lua|python|code|macro)\b|\bperform\b.*\b(?:actions?|command)\b/i
/** What does something by itself from then on: begins with the Mac, sends each letter on, opens a file at its hour. */
const STAYS = /^(?:login item|folder action|launch agent|rule|open file alarm)$/i
const ENDS = /^(?:shut ?down|restart|log ?out|logout|sleep|erase|authorize)$/i
/** What cannot be taken back, or may be anything: a shortcut of the person's, a program that is built and begun. */
const GRAVE =
  /^(?:delete|remove|empty|send|bounce|dispatch|post|publish|share|buy|purchase|pay|run|build|test|debug|execute|attach)\b/i
/** What does away with something as it is set: a letter's “deleted status”, an account's “delete mail on server”. */
const AWAY = /\b(?:deleted?|empty|erase)\b/i
/** What is written over by a command, and the place things are thrown away in. */
const OVER = /^replacing$/i
const TRASH = /\.trash\w*$/i
/** What is nobody's to read or to write but the person's; whether there is one may be asked. */
const SECRET = /\bpass[\s_-]?(?:words?|phrases?|codes?)\b|\bsecrets?\b/i

const FINDER = 'com.apple.finder'
const SYSTEM = 'com.apple.systemevents'
/** What of System Events is told of from here, by its codes: the dark look, the Dock, the desktop with its picture, the screen saver, and its own name. Its processes and
 *  their windows are every app's there is, and its files are the Finder's. */
const OF_SYSTEM: ReadonlySet<string> = new Set([
  'aprp',
  'dpas',
  'curd',
  'dskp',
  'ssvc',
  'ssvp',
  'ssav',
  'pnam',
  'vers',
])

/** What opens the address it is told, whatever that is the address of. */
const OPENS = /\b(?:url|location)\b/i
/** The addresses that are opened from here: a page, a letter to write, a calendar or a store to look at. */
const PLACES: ReadonlySet<string> = new Set([
  'http',
  'https',
  'mailto',
  'webcal',
  'feed',
  'itms',
  'itmss',
  'music',
])
/** The addresses that do something as they are come to, in a page or in an app of the person's. */
const DOES =
  /^(?:javascript|vbscript|data|shortcuts|applescript|terminal|x-man-page|ssh|telnet|vnc|smb)$/i
const schemeOf = (text: string): string | undefined =>
  /^\s*([a-z][a-z0-9+.-]*):/i.exec(text)?.[1]?.toLowerCase()

/** What a shape of an address may be told of an app's own words for it: `verb`: it is opened, else it is kept or gone to. */
export function mayBeAddress(text: string, isOpened: boolean): void {
  const scheme = schemeOf(text)
  if (scheme === undefined) return
  if (isOpened ? !PLACES.has(scheme) : DOES.test(scheme))
    throw new Error(
      `an address of “${scheme}:” does something of its own, and is told to no app from here`,
    )
}

/** Localix Code's own pages in a browser: what is said there is of the person's other chats, and no agent's to read. */
const OWN = /^https?:\/\/(?:code|id)\.localix\.ai(?=[/:?#]|$)/i
export function mayBePage(address: Wire): void {
  if ([address].flat().some((one) => typeof one === 'string' && OWN.test(one)))
    throw new Error('that page is Localix Code itself: nothing is read in it from here')
}

/** What System Events may be told: to say how something of it is, to have it otherwise, to begin and to end the screen saver. */
const OF_SYSTEM_DONE: ReadonlySet<string> = new Set([...LOOKS, 'coresetd', 'scsvstrt', 'scsvstop'])

const ofSystem = (app: string): Error =>
  new Error(
    `${app} is told of the dark look, the Dock, the desktop and the screen saver alone: an app's windows are worked by \`open('…')\`, and files by the Finder`,
  )

const runs = (what: string): Error =>
  new Error(
    `\`${what}\` runs what it is told, which is not done from here: your own tools run commands`,
  )

/** A command by its own words; it throws where nobody gives it from here. */
export function mayBeGiven({ id, name: app }: App, { said, name, code, fields }: Verb): void {
  if (id === SYSTEM && !OF_SYSTEM_DONE.has(code)) throw ofSystem(app)
  if (RUNS.test(said) || [...fields.values()].some((field) => RUNS.test(field.said)))
    throw runs(said)
  if (ENDS.test(said) || SECRET.test(said)) throw new Error(`\`${said}\` is the person's to choose`)
  if (id === FINDER && name === 'open')
    throw new Error(
      "a file is opened by `open('~/Letters/letter.txt')`, in the app the person has for it",
    )
}

/** Whether a field is of what stays the person's own: a password, not whether there is one. */
export const isSecret = ({ said, type }: Pick<Field, 'said' | 'type'>): boolean =>
  // A name of a program's own has its words in one: `userPassword`.
  SECRET.test(said.replaceAll(/(\p{Ll})(\p{Lu})/gu, '$1 $2')) && !type.includes('boolean')

export function mayBeRead(field: Pick<Field, 'said' | 'type'>): void {
  if (isSecret(field))
    throw new Error(`a ${field.said} is the person's own: it is neither read nor set from here`)
}

/** What something is told by, where that is to be put. */
export function mayBeSet(field: Pick<Field, 'said' | 'type'>, kind: Kind | null = null): void {
  mayBeRead(field)
  if (RUNS.test(field.said)) throw runs(field.said)
  if (kind !== null) mayBeMade(kind)
}

export function mayBeMade({ said }: Kind): void {
  if (RUNS.test(said)) throw runs(said)
  if (STAYS.test(said))
    throw new Error(
      `${/^[aeiou]/i.test(said) ? 'an' : 'a'} ${said} does something by itself from then on: that is the person's to set`,
    )
}

/** Whether something is thrown away by being set so: that waits for the person's yes as the command for it does. */
export const doesAway = ({ said }: Pick<Field, 'said'>, value: unknown): boolean =>
  AWAY.test(said) && value !== false

/** Whether it is done only after the person's yes: by its own word, or by what goes with it, `given` by the names it has for that. */
export const isGrave = (
  { said, fields }: Verb,
  given: readonly (readonly [string, unknown, string | undefined])[],
): boolean =>
  GRAVE.test(said) ||
  given.some(
    ([name, value, place]) =>
      (value === true && OVER.test(fields.get(name)?.said ?? name)) || TRASH.test(place ?? ''),
  )

const isCoded = (wire: Wire | undefined): wire is { readonly type: string } =>
  typeof wire === 'object' && wire !== null && !isSpec(wire) && 'type' in wire

/** The outermost thing a thing stands in, and those its test or its range has in it. */
function outermostOf({ want, form, key, from }: Spec): readonly string[] {
  // What a property is called by is no thing.
  const beside = isCoded(key) ? [] : outermost(key)
  if (isSpec(from)) return [...outermostOf(from), ...beside]
  // What stands in the one a test is of, or a range is in, is of that one.
  if (from !== undefined && from !== null) return beside
  return [form === BY.property && isCoded(key) ? key.type : want, ...beside]
}

/** The same of all that a command is of and that goes with it; and the kinds it names. */
function outermost(wire: Wire | undefined): readonly string[] {
  if (wire === undefined || wire === null || typeof wire !== 'object') return []
  if (isSpec(wire)) return outermostOf(wire)
  if (isCoded(wire)) return [wire.type]
  return Object.values(wire).flatMap((one) => outermost(one))
}

/** Every text in what is told. */
const textsIn = (wire: Wire | undefined): readonly string[] => {
  if (typeof wire === 'string') return [wire]
  if (wire === undefined || wire === null || typeof wire !== 'object' || isSpec(wire)) return []
  return Object.values(wire).flatMap((one) => textsIn(one))
}

/** The last look at a command before it goes. `said`: its own word. */
export function gate(
  app: App,
  { command, direct, fields = {} }: Omit<Command, 'app'>,
  said = '',
): void {
  if (OPENS.test(said) || command === 'GURLGURL')
    for (const text of [direct, ...Object.values(fields)].flatMap(textsIn)) mayBeAddress(text, true)
  if (app.id !== SYSTEM) return
  const { data, ...others } = fields
  // What it is of is one of these things, and nothing else is told beside: what is put there may be anything.
  const beside = Object.values(others).flatMap(outermost)
  const of = [...outermost(direct), ...beside, ...outermost(data)]
  const isOne =
    isSpec(direct) ||
    isCoded(direct) ||
    (direct === undefined && LOOKS.has(command) && beside.length > 0)
  if (!OF_SYSTEM_DONE.has(command) || !isOne || !of.every((code) => OF_SYSTEM.has(code)))
    throw ofSystem(app.name)
}
