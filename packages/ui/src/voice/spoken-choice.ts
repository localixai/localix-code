/**
 * What an utterance picks where a question has answers to pick from: by its number ("the second one",
 * "2"), or by its words, as many as tell it from the others. Only all that was said counts, the words
 * around a pick aside ("let's go with", "option"): an answer is never guessed from a part of a
 * sentence, which may say the opposite. Pure.
 */
import { answerIn, bare } from './spoken-words.ts'

const NUMBERS: readonly string[] = [
  'one first 1st',
  'two second 2nd',
  'three third 3rd',
  'four fourth 4th',
  'five fifth 5th',
  'six sixth 6th',
  'seven seventh 7th',
  'eight eighth 8th',
  'nine ninth 9th',
]

const NUMBER_OF: ReadonlyMap<string, number> = new Map(
  NUMBERS.flatMap((line, at) => line.split(' ').map((word) => [word, at + 1] as const)),
)

const LAST = 'last'

/** Said around a pick, and never the pick itself. */
const AROUND = new Set(
  "the a an option number answer choice i want choose pick take use please go with let's lets let us me it".split(
    ' ',
  ),
)

const wordsIn = (text: string): readonly string[] => bare(text).split(' ').filter(Boolean)

/** The words that pick, or all of them where nothing else was said. */
function meant(text: string): readonly string[] {
  const all = wordsIn(text)
  const left = all.filter((word) => !AROUND.has(word))
  // "The second one", "the first one": the last word is no number.
  const rest = left.length > 1 && left.at(-1) === 'one' ? left.slice(0, -1) : left
  return rest.length === 0 ? all : rest
}

/** A whole number as it is said, in digits or, up to nine, in words. */
export function numberIn(text: string): number | null {
  const [word, ...more] = meant(text)
  if (word === undefined || more.length > 0) return null
  const digits = /^(\d+)(?:st|nd|rd|th)?$/u.exec(word)?.[1]
  return digits === undefined ? (NUMBER_OF.get(word) ?? null) : Number(digits)
}

/** Which row a number names, of so many. */
function rowIn(text: string, count: number): number | null {
  const words = meant(text)
  if (words.length === 1 && words[0] === LAST) return count - 1
  const number = numberIn(text)
  return number !== null && number >= 1 && number <= count ? number - 1 : null
}

/** The only one that holds; null, none does or several do. */
function only(labels: readonly string[], holds: (label: string) => boolean): number | null {
  const found = labels.flatMap((label, at) => (holds(label) ? [at] : []))
  return found.length === 1 ? (found[0] ?? null) : null
}

/** So short a word tells no answer from another. */
const TELLS = 3

/** The answer said whole, or by its number: all that may give leave. */
export function wholeChoiceIn(text: string, labels: readonly string[]): number | null {
  const said = meant(text).join(' ')
  if (said === '') return null
  const same = only(
    labels,
    (label) => bare(label) === bare(text) || meant(label).join(' ') === said,
  )
  return same ?? rowIn(text, labels.length)
}

/** Which of the answers was said, by a part of its words too; null, none for sure. */
export function choiceIn(text: string, labels: readonly string[]): number | null {
  const whole = wholeChoiceIn(text, labels)
  if (whole !== null) return whole
  const answer = answerIn(text)
  if (answer !== null) {
    const agrees = only(labels, (label) => answerIn(label) === answer)
    if (agrees !== null) return agrees
  }
  const said = meant(text).join(' ')
  if (said.length < TELLS || meant(text).every((word) => AROUND.has(word))) return null
  return only(labels, (label) => ` ${bare(label)} `.includes(` ${said} `))
}

const ALL = new Set(['all', 'all of them', 'everything'])

/** Between two answers said together. */
const BETWEEN = /\s*(?:[,;]|\s(?:and|plus)\s)\s*/iu

/** Which of them were said, where several may be; null, one of the words was none. */
export function choicesIn(text: string, labels: readonly string[]): readonly number[] | null {
  if (ALL.has(bare(text))) return labels.map((_, at) => at)
  const whole = choiceIn(text, labels)
  if (whole !== null) return [whole]
  const each = text
    .split(BETWEEN)
    .filter((part) => bare(part) !== '')
    .map((part) => choiceIn(part, labels))
  const found = each.filter((at) => at !== null)
  return found.length === 0 || found.length < each.length ? null : [...new Set(found)]
}
