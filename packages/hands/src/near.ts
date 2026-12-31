/**
 * A control by a part of what it is called, as a person names one: a chat by whom it is with, though its row says the last words
 * of it too; a button by its words, though a count follows them. What only shows something is known by any of its words; what does
 * something by its own alone, since “Delete” is not “Delete All”. The one that fits is meant, and of several none.
 */
import type { Control, Purpose } from './control.ts'

/** What shows a thing, and is told with all the words of it. */
const SHOWS = /^(row|option|link|cell|tab|img|text|heading|group)$/
/** What is written in or picked from: what goes there wrong is seen there, and is changed again. */
const FIELDS = /^(textbox|searchbox|combobox|spinbutton)$/

/** Fewer letters than this are no words to know a thing by. */
const FEWEST = 3

const plain = (text: string): string =>
  text
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')

const isLetter = (letter: string | undefined): boolean => /[\p{L}\p{N}]/u.test(letter ?? '')

/** Where the whole words `sought` stand in `said`; -1, nowhere. */
function placeOf(sought: string, said: string): number {
  for (let at = said.indexOf(sought); at >= 0; at = said.indexOf(sought, at + 1))
    if (!isLetter(said[at - 1]) && !isLetter(said[at + sought.length])) return at
  return -1
}

/** What stands before a name's own count or state: “Today, 3 reminders”, “Inbox (2)”. */
const ownOf = (name: string): string => plain(name.split(/, | \(| \| |: | – /)[0] ?? name)

/** The control of those in reach that a part of its name tells; null, none does or several do. */
export function nearest(all: readonly Control[], name: string, op: Purpose): Control | null {
  const sought = plain(name)
  if (sought.length < FEWEST) return null
  const isField = op === 'type' || op === 'select'
  const isTold = ({ role }: Control) => (isField ? FIELDS : SHOWS).test(role)
  const said = (one: Control) => plain(one.name === '' ? (one.says ?? '') : one.name)
  const isPressed = ({ role }: Control) => role !== 'text' && isField === FIELDS.test(role)
  const levels: readonly ((one: Control) => boolean)[] = [
    (one) => isPressed(one) && ownOf(one.name) === sought,
    (one) => isTold(one) && placeOf(sought, said(one)) === 0,
    (one) => isTold(one) && placeOf(sought, said(one)) > 0,
  ]
  const seen = all.filter((one) => one.away !== true)
  for (const isIt of levels) {
    const fitting = seen.filter(isIt)
    // Words alone are meant where nothing else has them.
    const pressed = fitting.filter(isPressed)
    const [one, ...others] = pressed.length > 0 ? pressed : fitting
    if (one !== undefined) return others.length === 0 ? one : null
  }
  return null
}
