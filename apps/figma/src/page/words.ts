/**
 * What the page says while it is not paired with this computer's localixd: how to begin, and for
 * each way a pairing fails what happened and what to do, in plain words.
 */
import type { PairFailure } from '@localix-code/transport-relay'

/** Why the screen is up: the first time, or localixd stopped letting this plugin in. */
export type Why = 'first' | 'lost'

/** Makes the code. The `work` profile reads and changes files in the person's projects and starts
 *  chats there; it signs nobody in, updates nothing and manages no device. */
export const PAIR_COMMAND = 'localixd devices add --profile work'

export const TITLES: { readonly [W in Why]: { readonly title: string; readonly lead: string } } = {
  first: {
    title: 'Connect Figma to this computer',
    lead: 'Your agents run on this computer. Run this once in a terminal and type the code it shows.',
  },
  lost: {
    title: 'Connect Figma again',
    lead: 'This computer no longer lets the plugin in. Run this in a terminal and type the code it shows.',
  },
}

/** The plugin itself failed, which no update of localixd mends: said with what broke. */
export const BROKEN = 'The plugin could not make the connection.'

export const FAILURES: { readonly [F in PairFailure]: string } = {
  not_a_code: 'A code is twelve letters and digits, like 7K3M-9QPX-T2HV.',
  unreachable:
    'Localix Code is not running on this computer. Open it, or run localixd serve, then try again.',
  no_invite: 'That code was used or has run out. Run the command again for a new one.',
  wrong_code: 'That is not the code the command showed. Run the command again for a new one.',
  protocol: 'Localix Code did not answer as it should. Update it, then try again.',
}
