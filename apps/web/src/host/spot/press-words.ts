/**
 * How a person asks for a press in their own language: "нажми Сохранить" is a name of the window with words round it, and
 * nobody can say of words in every language that they mean "press" and not "don't". So it is learned and never listed: words that
 * went to the agent, which then pressed that very control before anything else, mean a press once they were understood so of two
 * controls that are called otherwise. With one alone they may be a part of what is said of that one ("may I save"). What is
 * remembered is the few words round the name, on this computer.
 */
import { fields, record, string } from '@localix-code/contracts'

const KEY = 'localix-code:press-words'
/** More words round a name are a wish, and the agent's. */
const ROUND = 3
const none = (): void => undefined
/** In place of the first control words were understood with: there was another, and they are sure. */
const SURE = ''
const KEPT = 50
/** The agent has pressed by then, or does something else. */
const LATE_MS = 60_000

/** Where the name stood among the words. */
const NAME = '…'

const segments = new Intl.Segmenter(undefined, { granularity: 'word' })

/** The words of a text, in a language that writes no space between them too. */
const wordsOf = (text: string): readonly string[] =>
  Array.from(segments.segment(text.toLowerCase()))
    .filter(({ isWordLike }) => isWordLike === true)
    .map(({ segment }) => segment)

/** The words round `name` in what was said; null, it is not said there, or by itself. */
export function roundOf(said: string, name: string): string | null {
  const [all, named] = [wordsOf(said), wordsOf(name)]
  const left = all.length - named.length
  if (named.length === 0 || left < 1 || left > ROUND) return null
  const at = all.findIndex((_, from) => named.every((word, on) => all[from + on] === word))
  if (at < 0) return null
  return [...all.slice(0, at), NAME, ...all.slice(at + named.length)].join(' ')
}

interface Meant {
  readonly name: string
  readonly round: string
}

/** The name in the window that was said with other words round it: the longest; null, there is none, or not one alone. */
export function meantIn(said: string, names: readonly string[]): Meant | null {
  const all = [...new Set(names)].flatMap((name) => {
    const round = roundOf(said, name)
    return round === null ? [] : [{ name, round }]
  })
  const [one, next] = all.toSorted((a, b) => wordsOf(b.name).length - wordsOf(a.name).length)
  if (one === undefined) return null
  return next !== undefined && wordsOf(next.name).length === wordsOf(one.name).length ? null : one
}

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>

const learned = fields({ words: record(string) })

export class PressWords {
  private waits: (Meant & { readonly desk: number; readonly until: number }) | null = null

  constructor(
    private readonly storage: Storage | undefined,
    private readonly now: () => number = Date.now,
  ) {}

  /** The name that is to be pressed at once by what was said; null, nobody knows, and what the agent does first is learned from. */
  meant(desk: number, said: string, names: readonly string[]): string | null {
    const one = meantIn(said, names)
    this.waits = null
    if (one === null) return null
    if (this.known()[one.round] === SURE) return one.name
    this.waits = { ...one, desk, until: this.now() + LATE_MS }
    return null
  }

  /** An agent acts there: `name`, what it presses; null, it does another thing. The answer is called once that is done: a press the person has said no to, or that came to nothing, is
   *  no word for what they had said. */
  acted(desk: number, name: string | null): () => void {
    const { waits } = this
    if (waits === null || waits.desk !== desk) return none
    this.waits = null
    return name !== waits.name || this.now() > waits.until ? none : () => this.learns(waits)
  }

  private learns(waits: Meant): void {
    const { [waits.round]: before, ...others } = this.known()
    const now = before === undefined || before === waits.name ? waits.name : SURE
    const kept = [...Object.entries(others).slice(1 - KEPT), [waits.round, now]]
    try {
      this.storage?.setItem(KEY, JSON.stringify({ words: Object.fromEntries(kept) }))
    } catch {
      // No room there: it is learned another time.
    }
  }

  private known(): Readonly<Record<string, string>> {
    try {
      return learned(JSON.parse(this.storage?.getItem(KEY) ?? '{}'))?.words ?? {}
    } catch {
      return {}
    }
  }
}

let shared: PressWords | undefined
/** This page's, where every chat's agent acts and every word is heard. */
export const pressWords = (): PressWords => (shared ??= new PressWords(globalThis.localStorage))
