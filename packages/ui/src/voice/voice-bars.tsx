/**
 * A voice as it is heard, in the composer's one button: five short lines that rise with how loud it is,
 * the middle one first and those beside it a moment later, so each word goes outwards as a ripple. Silent
 * they are five dots. Their heights are the loudness itself (`voice.css`); until the first word a slow, low
 * swell goes through the dots, from the middle out: it is the person's turn.
 */
import { Icon } from '../icons/icon.tsx'

/** How long ago each line's loudness was, in steps of the microphone's, from the middle out. */
const AGES = [2, 1, 0, 1, 2] as const
/** The steps that are kept, by the most of `AGES`. */
const KEPT = 3
/** How loud speech is lies in the upper part of the scale: this spreads it over the whole. */
const SPREAD = 3
/** Louder than this somebody speaks, and the swell is out of the way. */
const SPEAKS = 0.03

/** Tells `place` the loudness as it comes, for the lines in it. */
export function ripples(place: () => HTMLElement | null): (level: number) => void {
  let last: readonly number[] = []
  return (level) => {
    last = [level ** SPREAD, ...last].slice(0, KEPT)
    place()?.toggleAttribute(
      'data-loud',
      last.some((each) => each > SPEAKS),
    )
    for (const [age, each] of last.entries())
      place()?.style.setProperty(`--lx-loud-${age}`, each.toFixed(2))
  }
}

export const VoiceBars = () => (
  <span className="lx-voice-bars" aria-hidden="true">
    {AGES.map((age, at) => (
      // oxlint-disable-next-line react/no-array-index-key -- the five never change places
      <i key={at} data-age={age} />
    ))}
    {/* What a press does, under the pointer: it is done, or, before a word, the microphone is shut. */}
    <Icon name="check" size={15} />
    <Icon name="mic-off" size={15} className="lx-voice-shuts" />
  </span>
)
