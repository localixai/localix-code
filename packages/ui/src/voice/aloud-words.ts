/**
 * What of an answer is said aloud, and in which language. The beginning alone, in whole sentences: an answer to a coder is long,
 * and it is there to be read. Code, tables, addresses and marks are for the eye. Pure.
 */

/** So much is said, some twenty seconds of it; the sentence that passes it is the last. */
const ENOUGH = 260
const LONGEST = 600

/** A line only the eye takes: a table's, a picture's, a rule. */
const isDrawn = (line: string): boolean => /^\s*(?:\||!\[|[-*_=]{3,}\s*$)/.test(line)

/** A line's words without its marks: a link by its name, a file by its last part, what stands in code by itself. */
const wordsOf = (line: string): string =>
  line
    .replace(/^\s*(?:[-*+]|\d+[.)]|#+|>)\s+/, '')
    .replaceAll(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replaceAll(/<?https?:\/\/\S+>?/g, '')
    .replaceAll(/(?:[\w.@~-]*\/)+([\w.-]+)/g, '$1')
    .replaceAll(/[*_`~]+/g, '')
    .replaceAll(/\s+/g, ' ')
    .trim()

/** A line that ends with no mark of its own is a sentence all the same. */
const ended = (line: string): string => (/[.!?…:;,]$/.test(line) ? line : `${line}.`)

/** The beginning of `markdown` as it is said; empty where there is nothing to say. */
export function aloud(markdown: string): string {
  const lines = markdown
    .replaceAll(/```[\s\S]*?(?:```|$)/g, '\n')
    .split('\n')
    .filter((line) => !isDrawn(line))
    .map(wordsOf)
    .filter((line) => /[\p{L}\p{N}]/u.test(line))
    .map(ended)
  const sentences = lines.join(' ').match(/[^.!?…]+(?:[.!?…]+(?=\s|$)|[.!?…]+[^\s]*)*/g) ?? []
  let said = ''
  for (const sentence of sentences) {
    if (said.length >= ENOUGH) break
    said = `${said} ${sentence.trim()}`.trim()
  }
  return said.slice(0, LONGEST)
}

/** Scripts one language of those that are spoken here is told by; a language of its own letters needs no guess. */
const SCRIPTS: readonly (readonly [RegExp, readonly string[]])[] = [
  [/\p{Script=Hangul}/u, ['ko']],
  [/[\p{Script=Hiragana}\p{Script=Katakana}]/u, ['ja']],
  [/\p{Script=Arabic}/u, ['ar']],
  [/\p{Script=Greek}/u, ['el']],
  [/\p{Script=Devanagari}/u, ['hi']],
  [/[іїєґ]/iu, ['uk']],
  [/\p{Script=Cyrillic}/u, ['ru', 'uk', 'bg']],
]
const ENGLISH = /\b(?:the|is|are|and|to|of|you|it|in|for|this|with|was|not)\b/gi

/** The language of a text, by its letters and then by what the person speaks (`languages`). */
export function languageOf(text: string, languages: readonly string[]): string {
  const script = SCRIPTS.find(([letters]) => letters.test(text))
  if (script !== undefined) {
    const [, of] = script
    return of.length === 1 || of.length === 0
      ? (of[0] ?? 'en')
      : (languages.find((code) => of.includes(code)) ?? of[0] ?? 'en')
  }
  const own = languages.find(
    (code) => code !== 'en' && !SCRIPTS.some(([, of]) => of.includes(code)),
  )
  const english = text.match(ENGLISH)?.length ?? 0
  return own === undefined || english >= 2 ? 'en' : own
}
