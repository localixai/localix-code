/**
 * The catalogue's state of the window over other apps where the agent is done before it has said so, and where
 * a picture was sent.
 */
import type { SpotTold } from '@localix-code/ui'

/** `told`: the window over an app that has a form; `talked`: what was said in it before. */
export const doneStates = (told: SpotTold, talked: readonly (readonly [string, string])[]) => ({
  done: {
    label: 'Done, while the agent writes its closing words',
    told,
    press: 'Fill the form',
    answer: 'I have the company’s papers, and fill in its name and address.',
    busy: true as const,
    done: true as const,
  },
  'whole-sent': {
    label: 'A picture that was sent',
    told,
    own: 'What is this?',
    answer: 'A sheet of four screens.',
    sent: true as const,
    talked,
  },
})
