/** The catalogue's state of a question in the window over other apps: the agent's leave to run a command. */
import type { SpotTold } from '@localix-code/ui'

export const askStates = (told: SpotTold) => ({
  runs: {
    label: 'Leave to run a command',
    told,
    own: 'Mend the cart and run its tests',
    answer: 'The rounding is one now. I run the tests of the cart.',
    busy: true as const,
    asks: 'run' as const,
  },
})
