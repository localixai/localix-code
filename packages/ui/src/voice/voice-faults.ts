/** Why something of voice could not be brought to the computer, in a line. */
import type { VoiceMissing } from '@localix-code/contracts'

export const FAULTS: { readonly [F in VoiceMissing]: string } = {
  offline: 'The download stopped: no connection.',
  damaged: 'The download was damaged.',
  space: 'There is no room for it on the computer.',
  unsupported: 'This computer cannot hear speech yet.',
  broken: 'It could not be set up.',
  refused: 'This device may not add to that computer.',
  stopped: 'The download stopped before its end.',
}
