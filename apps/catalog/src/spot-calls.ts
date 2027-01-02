/** The catalogue's states of a call in the window over other apps: its card, and its session unfolded. */
import type { SpotTold } from '@localix-code/ui'

import { SAYS } from './spot-looks.ts'

export const callStates = (told: SpotTold) => ({
  'call-listens': { label: 'A call, begun', told, calls: 'card' as const, until: 0 },
  'call-hears': { label: 'A call, as it is heard', told, calls: 'card' as const },
  'call-works': {
    label: 'A call, the agent works',
    told,
    own: 'Why does the total differ?',
    answer: 'I read how the cart and the receipt are summed.',
    busy: true as const,
    calls: 'card' as const,
  },
  'call-answers': {
    label: 'A call, answered',
    told,
    own: 'Mend the cart',
    answer: 'The cart is mended. Shall I run its tests?',
    calls: 'card' as const,
    until: 0,
  },
  'call-long': {
    label: 'A call, its session as tall as it gets',
    told,
    own: 'Why does the total differ?',
    answer: [SAYS, SAYS, SAYS, SAYS].join('\n\n'),
    calls: 'open' as const,
    until: 0,
  },
  'call-open': {
    label: 'A call, its session unfolded',
    told,
    own: 'Why does the total differ?',
    answer: SAYS,
    calls: 'open' as const,
    until: 0,
  },
  waits: {
    label: 'On a call, before the first word',
    told,
    calls: 'open' as const,
    until: 0,
  },
  'waits-reply': {
    label: 'On a call, after an answer',
    told,
    own: 'Why does the total differ?',
    answer: SAYS,
    calls: 'open' as const,
    until: 0,
  },
  'waits-asks': {
    label: 'On a call, leave to run a command',
    told,
    own: 'Mend the cart and run its tests',
    answer: 'The rounding is one now. I run the tests of the cart.',
    busy: true as const,
    asks: 'run' as const,
    calls: 'open' as const,
    until: 0,
  },
})
