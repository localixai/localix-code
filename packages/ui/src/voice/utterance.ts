/**
 * When a person who speaks hands free has said what they had to: they are silent, and no new word has come
 * for a moment, a longer one where they are still thinking. Whether they are, the computer tells of many languages from
 * how the last words sound and what they say; of the others the last word does ("and", a comma). Who says nothing
 * at all is waited for a while only. Times are given, none is read here. Pure.
 */

import { isStop } from './spoken-words.ts'

/** Silent for so long after a word, they are done; after one that is left open, so long. */
const DONE_MS = 1800
const OPEN_MS = 3200
/** For a sentence with a clear end, let the last words settle while the room goes quiet. */
const STABLE_MS = 450
const QUIET_MS = 1100
/** Told by the computer: at least so likely, they have finished, and a shorter silence is enough; less than the other, they are
 *  thinking. Measured on people's recordings in six languages: the first is said of 92 to 100 ends in a hundred and of 10 breaks
 *  in the middle of a thought at the most, the other of 3 ends at the most. */
const FINISHED = 0.5
const THINKING = 0.25
const SOON_MS = 1100
const SETTLED_MS = 300
/** So long the voice may still be heard with no word come of it: past it, that is the room. */
const ROOM_MS = 2500
/** Silent for so long, it is not a breath between two sounds. */
const HUSH_MS = 500
/** Nobody has said a word for so long: another voice takes its place, well within the ten minutes one may last. */
const NOBODY_MS = 5 * 60_000

/** How long what is waited for: a pause after words, which may end sooner than any other, and nobody's voice. */
export interface Pace {
  readonly done: (text: string) => number
  /** Whether that is counted from the end of the voice and not of its words, which the computer tells later: only for what
   *  is whole as it stands, since a pause to think is longer than that. */
  readonly bySound: (text: string) => boolean
  readonly nobody: number
}

const TALK_PACE: Pace = { done: () => DONE_MS, bySound: () => false, nobody: NOBODY_MS }

/** While an agent works: "stop" is done as soon as it is said, and anything else is a message as it ever is. */
export const STOP_PACE: Pace = {
  done: (text) => (isStop(text) ? 300 : DONE_MS),
  bySound: isStop,
  nobody: NOBODY_MS,
}

/** Louder than this part of the loudest so far is a voice. */
const VOICE_PART = 0.35
const VOICE_LEAST = 0.06

/** Words nobody ends with, in the languages people speak to it most. */
const LEFT_OPEN = new Set(
  [
    'and or but so because if when that which who the a an of to for with in on at from by my your is are',
    'и а но или что чтобы если когда который потому как в на с к по для от из у о об за под при мой это',
    'і й та але або що щоб якщо коли який бо як у з до від про',
    'und oder aber dass wenn weil der die das ein eine mit für von zu',
    'et ou mais que si quand le la les un une de du avec pour à',
    'y o pero que si cuando el la los las un una de con para por',
  ].flatMap((line) => line.split(' ')),
)

const lastOf = (text: string): string => /[\p{L}\p{N}’']+$/u.exec(text.toLowerCase())?.[0] ?? ''

const endsSentence = (text: string): boolean =>
  /\p{Sentence_Terminal}[\p{Pe}\p{Pf}"']*\s*$/u.test(text)

/** Whether more is to come, by how it ends. */
export const isLeftOpen = (text: string): boolean => {
  const said = text.trim()
  if (/(?:\.{2,}|[…\p{Dash_Punctuation}])$/u.test(said)) return true
  if (/\p{Terminal_Punctuation}$/u.test(said)) return !endsSentence(said)
  return LEFT_OPEN.has(lastOf(said))
}

/** What there is to do, and in how long, if nothing more is heard. */
export interface Due {
  readonly does: 'done' | 'nobody'
  readonly within: number
}

export class Utterance {
  private text = ''
  private repeated = false
  private wordAt: number
  private voiceAt = 0
  private loudest = 0
  private finished: number | null = null

  constructor(
    private readonly since: number,
    private readonly pace: Pace = TALK_PACE,
  ) {
    this.wordAt = since
  }

  heard(text: string, now: number): void {
    this.repeated = text === this.text
    if (this.repeated) return
    this.text = text
    this.wordAt = now
  }

  /** What the computer says of the silence there is now: how likely it is an end; null, nothing. */
  told(finished: number | null): void {
    this.finished = finished
  }

  loud(level: number, now: number): void {
    this.loudest = Math.max(this.loudest, level)
    if (level >= Math.max(VOICE_LEAST, this.loudest * VOICE_PART)) this.voiceAt = now
  }

  private isOver(): boolean {
    return this.finished !== null && this.finished >= FINISHED
  }

  /** Whether more is to come: as the computer hears it, and else by the last word. */
  private isOpen(): boolean {
    return this.finished === null ? isLeftOpen(this.text) : this.finished < THINKING
  }

  due(now: number): Due {
    if (this.text.trim() === '')
      return { does: 'nobody', within: Math.max(0, this.since + this.pace.nobody - now) }
    const bySound = this.pace.bySound(this.text)
    const open = !bySound && this.isOpen()
    const ends = this.finished === null ? this.repeated || endsSentence(this.text) : this.isOver()
    if (!open && !bySound && this.voiceAt > 0 && ends) {
      const [still, quiet] = this.isOver() ? [SETTLED_MS, SOON_MS] : [STABLE_MS, QUIET_MS]
      // A late transcript must still stand unchanged for a moment. A noisy room cannot postpone it forever.
      const ready = Math.max(this.wordAt + still, this.voiceAt + quiet)
      const limit = this.wordAt + DONE_MS + ROOM_MS
      return { does: 'done', within: Math.max(0, Math.min(ready, limit) - now) }
    }
    const pause = open ? OPEN_MS : this.pace.done(this.text)
    const silent = Math.min(this.voiceAt + HUSH_MS, this.wordAt + pause + ROOM_MS)
    const isHeard = this.voiceAt > 0 && bySound
    const from = isHeard ? Math.min(this.voiceAt, this.wordAt) : this.wordAt
    return { does: 'done', within: Math.max(0, Math.max(from + pause, silent) - now) }
  }
}
