/**
 * What of an app's menus is meant by a program's words: a command by its path, however its parts are parted, and one by its own name alone, which a program gives that takes it
 * for a button of the window.
 */
import { STEP } from '../controls.ts'

/** As a path is written by whoever has not read ours. */
const PARTS = /\s*(?:->|→|▸|»|›|>)\s*/u

/** The path that words are; null, they are none. */
export function pathIn(words: string): string | null {
  const parts = words.split(PARTS).map((part) => part.trim())
  return parts.length > 1 && parts.every((part) => part !== '') ? parts.join(STEP) : null
}

const plain = (words: string): string =>
  words
    .replace(/(?:…|\.{3})$/, '')
    .trim()
    .toLowerCase()

/** So many commands are told of at most. */
const TOLD_OF = 8

/** The one command called so that only opens what the rest is chosen in (its name ends with a …), and those that are to be told of in its place: the ones called so, or else those
 *  that have all of the words. What acts at once is never guessed at: an Archive that is no mailbox of the window is the command that puts a letter away. */
export function commandsBy(
  paths: readonly string[],
  words: string,
): { readonly opens: string | null; readonly told: readonly string[] } {
  const sought = plain(words)
  const called = paths.filter((path) => plain(path.split(STEP).at(-1) ?? '') === sought)
  const [one, ...others] = called
  if (one !== undefined && others.length === 0 && /(?:…|\.{3})$/.test(one))
    return { opens: one, told: [] }
  const parts = sought.split(/\s+/)
  const near = paths.filter((path) => parts.every((part) => path.toLowerCase().includes(part)))
  return { opens: null, told: (called.length > 0 ? called : near).slice(0, TOLD_OF) }
}
