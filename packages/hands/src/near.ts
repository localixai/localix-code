/**
 * A control by a part of what it is called, as a person names one: a chat by whom it is with, though its row says the last words
 * of it too; a button by its words, though a count follows them. What only shows something is known by a whole part of its words, or by two of them and more; what does
 * something by its own alone, since “Delete” is not “Delete All”. The one that fits is meant, and of several none, wherever in a list they stand: “Anna” is not
 * Anna Smith, though no other Anna is in sight.
 */
import type { Control, Purpose } from './control.ts'

/** What shows a thing, and is told with all the words of it. */
const SHOWS = /^(row|option|link|cell|tab|img|text|heading|group|radio)$/
/** What is written in, picked from or set: what goes there wrong is seen there, and is changed again. */
const FIELDS = /^(textbox|searchbox|combobox|spinbutton|checkbox|switch|slider)$/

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

/** A name without the count or the state after it: “Today, 3 reminders”, “Inbox (2)”. */
export const countless = (name: string): string =>
  plain(name.replace(/[\s,:(–-]+\d[^\p{L}]*(?:\p{L}+\)?)?$/u, ''))

const lettersOf = (words: string): string => words.replaceAll(/[^\p{L}\p{N}]/gu, '')

/** What stands apart in a name: by what it is made of, and by the first of the signs that part it. */
const wholesOf = ({ name, parts = [] }: Control): readonly string[] =>
  [...parts, name.split(/, | \(| \| |: | – /)[0] ?? name].map(plain)

/** The control of those in reach that a part of its name tells; null, none does or several do. */
export function nearest(all: readonly Control[], name: string, op: Purpose): Control | null {
  const sought = plain(name)
  if (sought.length < FEWEST) return null
  const isField = op === 'type' || op === 'select'
  // One of a few buttons is set in a form as a box is, and pressed as what it shows.
  const isTold = ({ role }: Control) =>
    (isField ? FIELDS : SHOWS).test(role) || (op === 'type' && role === 'radio')
  const said = (one: Control) => plain(one.name === '' ? (one.says ?? '') : one.name)
  const isPressed = ({ role }: Control) => role !== 'text' && isField === FIELDS.test(role)
  // One word may be a part of somebody else's name; a field shows what was written into it.
  const isMany = isField || sought.includes(' ')
  const levels: readonly ((one: Control) => boolean)[] = [
    (one) => isPressed(one) && countless(one.name) === sought,
    (one) => isTold(one) && wholesOf(one).includes(sought),
    // As a person writes it, with other signs in it or none: “Email” is E-mail.
    (one) => isField && isTold(one) && lettersOf(said(one)) === lettersOf(sought),
    (one) => isMany && isTold(one) && placeOf(sought, said(one)) === 0,
    (one) => isMany && isTold(one) && placeOf(sought, said(one)) > 0,
    // The beginning of its words, for a field alone: “Gift wrap” is Gift wrapping.
    (one) => isField && isTold(one) && said(one).startsWith(sought),
  ]
  for (const isIt of levels) {
    const fitting = all.filter(isIt)
    // Words alone are meant where nothing else has them.
    const pressed = fitting.filter(isPressed)
    const [one, ...others] = pressed.length > 0 ? pressed : fitting
    if (one !== undefined) return others.length === 0 ? one : null
  }
  return null
}
