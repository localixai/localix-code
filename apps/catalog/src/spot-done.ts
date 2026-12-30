/**
 * The catalogue's state of the window over other apps where the agent is done before it has said so.
 */
import type { SpotTold } from '@localix-code/ui'

/** `told`: the window over an app that has a form. */
export const doneStates = (told: SpotTold) => ({
  done: {
    label: 'Done, while the agent writes its closing words',
    told,
    press: 'Fill the form',
    answer: 'I have the company’s papers, and fill in its name and address.',
    busy: true as const,
    done: true as const,
  },
})
