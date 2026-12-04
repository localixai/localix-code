/**
 * An agent a person adds by its command, not from the ACP registry: the line they typed read into
 * the words its program is started with, and the harness id its name gives. The words are split as
 * a shell splits them, quotes and a backslash keeping a word whole, and nothing of a shell is
 * run: no variable, no substitution, no second command. The daemon checks the rest.
 */
import type { HarnessId } from './brand.ts'
import { harnessId } from './brand.ts'

/**
 * One piece of a command line: a double-quoted run (a backslash in it keeps the next character), a
 * single-quoted run, a backslash and the character it keeps, plain characters, spaces between
 * words, or a quote left open (which makes the line no command).
 */
const PIECE = /"((?:[^"\\]|\\.)*)"|'([^']*)'|\\(.)|([^\s"'\\]+|\\$)|(\s+)|(["'])/gsy

/** What a piece adds to the word it is in: its text, or null where a word ends. */
function pieceText(piece: RegExpExecArray): string | null {
  const [, doubled, single, kept, plain] = piece
  if (doubled !== undefined) return doubled.replace(/\\(.)/gs, '$1')
  return single ?? kept ?? plain ?? null
}

/** A command as its words: never empty, the first the program it starts. */
export type CommandWords = readonly [string, ...string[]]

/** `words` as a command, or null when there is no word. */
export function asCommand(words: readonly string[]): CommandWords | null {
  const [program, ...rest] = words
  return program === undefined ? null : [program, ...rest]
}

/** The words of `line`, or null for an empty line or one with a quote left open. */
export function commandWords(line: string): CommandWords | null {
  const words: string[] = []
  let word: string | null = null
  PIECE.lastIndex = 0
  for (let piece = PIECE.exec(line); piece; piece = PIECE.exec(line)) {
    if (piece[6] !== undefined) return null
    const text = pieceText(piece)
    if (text !== null) word = (word ?? '') + text
    else if (word !== null) {
      words.push(word)
      word = null
    }
  }
  if (word !== null) words.push(word)
  return asCommand(words)
}

/** The id `name` gives: lowercase letters, digits and dashes, starting with a letter; or null. */
export function ownAgentId(name: string): HarnessId | null {
  const plain = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (!plain) return null
  return harnessId(/^[a-z]/.test(plain) ? plain : `agent-${plain}`)
}
