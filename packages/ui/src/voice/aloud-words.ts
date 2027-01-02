/**
 * What of an answer is said aloud, and in which language. The beginning alone, in whole sentences: an answer to a coder is long,
 * and it is there to be read. Code, tables, addresses and marks are for the eye. Pure.
 */

/** A short lead, as the agent is asked for in `aloud-ask.ts`. */
const LONGEST = 240
const sentences = new Intl.Segmenter(undefined, { granularity: 'sentence' })
const graphemes = new Intl.Segmenter()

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
const ended = (line: string): string =>
  /[\p{Terminal_Punctuation}…][\p{Pe}\p{Pf}"']*$/u.test(line) ? line : `${line}.`

interface Lead {
  readonly words: string
  /** Something of another kind follows: it does not grow any more. */
  readonly isOver: boolean
}

/** The opening paragraph, or the first list if that is how the answer begins. Do not read section titles as prose. */
function leadOf(markdown: string): Lead {
  const lines = markdown.replaceAll(/(```|~~~)[\s\S]*?(?:\1|$)/g, '\n').split('\n')
  let isOver = false
  let title = ''
  let lead = ''
  let list = false
  for (const [at, line] of lines.entries()) {
    const heading = /^\s*#{1,6}\s/u.test(line)
    const item = /^\s*(?:[-*+]|\d+[.)])\s/u.test(line)
    const words = isDrawn(line) ? '' : wordsOf(line)
    const empty = !/[\p{L}\p{N}]/u.test(words)
    // The last line may still be written: only one that is whole ends what is before it.
    isOver = at < lines.length - 1
    if (lead && (heading || empty || item !== list)) return { words: lead, isOver }
    if (empty) continue
    if (heading) {
      title = ended(words)
      continue
    }
    list = item
    lead = `${lead} ${ended(words)}`.trim()
    if (lead.length >= LONGEST) break
  }
  return { words: lead || title, isOver: false }
}

/** Even a single sentence can run on without a break. Keep a combined character together. */
function shortened(text: string): string {
  let start = ''
  for (const { segment } of graphemes.segment(text)) {
    if (start.length + segment.length >= LONGEST) break
    start += segment
  }
  return `${start.trimEnd()}…`
}

/** The beginning of `markdown` as it is said; empty where there is nothing to say. */
export const aloud = (markdown: string): string => twoOf(leadOf(markdown).words)

/** The same while the rest is still written: empty until nothing that comes can change it, the paragraph being over, or a third
 *  sentence begun. A letter tells that it is one: a number may still belong to the sentence before. */
export function opening(markdown: string): string {
  const { words, isOver } = leadOf(markdown)
  const third = [...sentences.segment(words)][2]
  return isOver || (third !== undefined && /\p{L}/u.test(third.segment)) ? twoOf(words) : ''
}

/** Its first two sentences, or as much of one as is said. */
function twoOf(words: string): string {
  let said = ''
  let count = 0
  for (const { segment } of sentences.segment(words)) {
    const next = said + segment
    if (next.trimEnd().length > LONGEST) return said.trimEnd() || shortened(segment)
    said = next
    count += 1
    if (count === 2) break
  }
  return said.trimEnd()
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
