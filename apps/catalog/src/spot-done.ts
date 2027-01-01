/** The catalogue's state of the window over other apps where a picture was sent. */
import type { SpotTold } from '@localix-code/ui'

/** `told`: the window over an app that has a form; `talked`: what was said in it before. */
export const doneStates = (told: SpotTold, talked: readonly (readonly [string, string])[]) => ({
  'whole-sent': {
    label: 'A picture that was sent',
    told,
    own: 'What is this?',
    answer: 'A sheet of four screens.',
    sent: true as const,
    talked,
  },
})
