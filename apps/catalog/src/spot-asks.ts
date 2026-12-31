/** The catalogue's states of a question in the window over other apps, and what is asked in them: a press the agent may not do unasked, of one thing or of many. */
import type { SpotTold } from '@localix-code/ui'

const GUESTS = Array.from(
  { length: 24 },
  (_, at) => `${at + 1}. Guest ${at + 1}, the letter about the trip`,
)
const LETTER = Array.from(
  { length: 12 },
  (_, at) => `Day ${at + 1}: a walk along the sea, and a museum after it.`,
)

/** The agent's own words, their lines told apart by a line separator, and what is really pressed after them. */
export const PRESSES = {
  press: 'Send the registration to the tax office?\nPress “Submit registration” in Safari',
  many: `Shall I send these to everybody on the list?\u2028${GUESTS.join('\u2028')}\nFill in the form in Mail: “${LETTER.join('\n')}”`,
} as const

/** `told`: the window over an app that has a form. */
export const askStates = (told: SpotTold) => ({
  asks: {
    label: 'A press that needs a word',
    told,
    press: 'Fill the form',
    answer: 'Everything is filled in but the passport numbers.',
    busy: true as const,
    asks: 'press' as const,
  },
  'asks-many': {
    label: 'A press that needs a word, of many and with a long text',
    told,
    press: 'Fill the form',
    answer: 'The letters are ready.',
    busy: true as const,
    asks: 'many' as const,
  },
  runs: {
    label: 'Leave to run a command',
    told,
    press: 'Fill the form',
    busy: true as const,
    asks: 'run' as const,
  },
})
