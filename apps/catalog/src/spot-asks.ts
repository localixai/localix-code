/** The catalogue's state of a question in the window over other apps: the agent's leave to run a command. */
import type { SpotTold } from '@localix-code/ui'

/** `told`: the window over an app that has a form. */
export const askStates = (told: SpotTold) => ({
  runs: {
    label: 'Leave to run a command',
    told,
    press: 'Fill the form',
    answer: 'Everything is filled in but the passport numbers.',
    busy: true as const,
    asks: 'run' as const,
  },
})
