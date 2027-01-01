/**
 * What can be asked for by one press: a sentence to the agent of the window's session, the same as
 * if the person had typed it. A deed says what the agent is shown for it, and what comes of its
 * answer. They are listed in `deeds-put.ts` and `deeds-say.ts`.
 */

/** What goes with the words: `spot` alone is quickest, so nothing more is sent than a deed needs. */
const SIGHTS = [
  /** The control and what is chosen or typed in it. */
  'spot',
  /** The text round it, as much of the window as fits, what is scrolled away too. */
  'window',
  /** The controls that can be filled and pressed, each with its ref. */
  'controls',
  /** The window as it looks: for what has no words of its own. */
  'picture',
] as const
export type Sight = (typeof SIGHTS)[number]

/** What the answer is: read in the window; the lines of the text that were wrong, put right
 *  (`mend.ts`); a text put in the place of theirs or behind it, always one; something
 *  done there; a thought kept among the project's ideas (`idea.ts`); or none, since the window has it
 *  itself and no agent is asked. */
const GIVES = ['says', 'mends', 'instead', 'after', 'does', 'keeps', 'finds'] as const
export type Gives = (typeof GIVES)[number]

export interface Deed {
  /** The button's words. */
  readonly label: string
  readonly ask: string
  readonly sees: Sight
  readonly gives: Gives
}

export const deed = (label: string, sees: Sight, gives: Gives, ask: string): Deed => ({
  label,
  ask,
  sees,
  gives,
})
