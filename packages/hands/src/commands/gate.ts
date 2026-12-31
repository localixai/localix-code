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

/** What runs what it is told: a line of the shell, a program, a script in somebody's page. */
const RUNS =
  /\b(?:scripts?|javascript|applescript|jxa|shell|unix)\b|\b(?:run|execute|evaluate)\b.*\b(?:lua|python|code|macro)\b/i
/** What begins by itself from then on. */
const STAYS = /^(?:login item|folder action|launch agent)$/i
const ENDS = /^(?:shut ?down|restart|log ?out|logout|sleep|erase)$/i
/** What cannot be taken back, or may be anything: a shortcut of the person's, a program that is built and begun. */
const GRAVE =
  /^(?:delete|remove|empty|send|post|publish|share|buy|purchase|pay|run|build|test|debug|execute)\b/i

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

const runs = (what: string): Error =>
  new Error(
    `\`${what}\` runs what it is told, which is not done from here: your own tools run commands`,
  )

/** A command by its own words; it throws where nobody gives it from here. */
export function mayBeGiven({ id }: App, { said, name, fields }: Verb): void {
  if (RUNS.test(said) || [...fields.values()].some((field) => RUNS.test(field.said)))
    throw runs(said)
  if (ENDS.test(said)) throw new Error(`\`${said}\` is the person's to choose`)
  if (id === FINDER && name === 'open')
    throw new Error(
      "a file is opened by `open('~/Letters/letter.txt')`, in the app the person has for it",
    )
}

/** What something is told by, where that is to be put. */
export function mayBeSet({ said }: Pick<Field, 'said'>): void {
  if (RUNS.test(said)) throw runs(said)
}

export function mayBeMade({ said }: Kind): void {
  if (RUNS.test(said)) throw runs(said)
  if (STAYS.test(said))
    throw new Error(`a ${said} begins by itself from then on: that is the person's to set`)
}

/** Whether it is done only after the person's yes. */
export const isGrave = ({ said }: Verb): boolean => GRAVE.test(said)

/** An address that is a program. */
export const isProgram = (text: string): boolean =>
  /^\s*(?:javascript|vbscript|data)\s*:/i.test(text)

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

/** The last look at a command before it goes. */
export function gate(app: App, { direct, fields = {} }: Omit<Command, 'app'>): void {
  if (app.id !== SYSTEM) return
  const of = [direct, ...Object.values(fields)].flatMap(outermost)
  if (of.length > 0 && of.every((code) => OF_SYSTEM.has(code))) return
  throw new Error(
    `${app.name} is told of the dark look, the Dock, the desktop and the screen saver alone: an app's windows are worked by \`open('…')\`, and files by the Finder`,
  )
}
