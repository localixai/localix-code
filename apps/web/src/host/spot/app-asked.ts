/**
 * How a question to the person names what is acted on in an app: a control by what they call it, and a
 * command by what it is done to. “Move to Trash” alone would be agreed to for a file they did not mean.
 */
import { array, fields, number, string } from '@localix-code/contracts'
import { shortName } from '@localix-code/hands'
import { keyLabel } from '@localix-code/ui'

import { partsOf } from './app-chord.ts'
import type { Args, Read } from './app-known.ts'

/** What of a name a question has room for. */
const SHOWN = 60
const quoted = (name: string): string =>
  `“${name.length > SHOWN ? `${name.slice(0, SHOWN - 1).trimEnd()}…` : name}”`

/** What a question calls a control: its name; one that has none, what stands by it. */
export function calledOf(control: Read): string {
  const name = shortName(control)
  if (name !== '') return quoted(name)
  return control.of === undefined
    ? `a ${control.role}`
    : `the ${control.role} by ${quoted(control.of)}`
}

/** What a question calls keys pressed together: ⌘Q, as their Mac writes it; Return alone by its name. */
export function keysOf(chord: string): string {
  const words = partsOf(chord).join('+')
  return words === 'enter' ? 'Return' : keyLabel(words, true)
}

/** A text as a question has it: whole, or as much as there is room for, and how much more there is. */
const TEXT = 600
export const textOf = (text: string): string =>
  text.length <= TEXT
    ? `“${text}”`
    : `“${text.slice(0, TEXT - 1)}…” and ${text.length - TEXT + 1} characters more`

const chosen = fields({ names: array(string), count: number, mark: string })

/** The roles of a menu's commands. */
const COMMANDS = new Set(['menuitem', 'menuitemcheckbox', 'menuitemradio'])
export const isCommand = ({ role }: Pick<Read, 'role'>): boolean => COMMANDS.has(role)

type Ask = (what: string, args: Args) => Promise<unknown>

/** What an act is of beside what it is pressed on: as a question says it, and what tells it from another of the same words. */
export interface Of {
  readonly said: string
  readonly is: string
}

/** What is chosen in the app, as a question ends with it: `, “note.txt” chosen`; empty, nobody knows. */
export async function forChosen(ask: Ask): Promise<Of> {
  const { names, count, mark: is } = await pickedNow(ask)
  if (names.length === 0) return { said: count > 1 ? `, ${count} items chosen` : '', is }
  const more = count > names.length ? ` and ${count - names.length} more` : ''
  return { said: `, ${names.map(quoted).join(', ')}${more} chosen`, is }
}

/** What a command of a control's own `menu` is of: that control, and all that is chosen with it where
 *  it is one of them. */
export async function forMenuOf(ask: Ask, menu: Read): Promise<Of> {
  const name = shortName(menu)
  const { names, count, mark: is } = await pickedNow(ask)
  if (name === '') return { said: '', is }
  const of = ` for ${quoted(name)}`
  if (count < 2) return { said: of, is }
  if (names.includes(name)) return { said: `${of} and all ${count} that are chosen`, is }
  // Only the first names are told: it may be one of the rest.
  return { said: names.length < count ? `${of}, with ${count} items chosen` : of, is }
}

/** Not known is no reason not to ask: the question stands without it. */
const pickedNow = async (ask: Ask) =>
  chosen(await ask('chosen', {}).catch(() => null)) ?? { names: [], count: 0, mark: '' }
