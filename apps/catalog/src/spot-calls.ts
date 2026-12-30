/** The catalogue's states of a call in the window over other apps: its card, and its session unfolded. */
import type { SpotTold } from '@localix-code/ui'

import { SAYS } from './spot-looks.ts'

/** `told`: the window over an app that has a form. */
export const callStates = (told: SpotTold) => ({
  'call-listens': { label: 'A call, begun', told, calls: 'card' as const, until: 0 },
  'call-hears': { label: 'A call, as it is heard', told, calls: 'card' as const },
  'call-works': {
    label: 'A call, the agent works',
    told,
    press: 'Fill the form',
    answer: 'I have the company’s papers, and fill in its name and address.',
    busy: true as const,
    calls: 'card' as const,
  },
  'call-answers': {
    label: 'A call, answered',
    told,
    press: 'Fill the form',
    answer: 'The form is filled in. Shall I send it?',
    calls: 'card' as const,
    until: 0,
  },
  'call-long': {
    label: 'A call, its session as tall as it gets',
    told,
    press: 'Summarize',
    answer: [SAYS, SAYS, SAYS, SAYS].join('\n\n'),
    calls: 'open' as const,
    until: 0,
  },
  'call-open': {
    label: 'A call, its session unfolded',
    told,
    press: 'Summarize',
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
    press: 'Summarize',
    answer: SAYS,
    calls: 'open' as const,
    until: 0,
  },
  'waits-asks': {
    label: 'On a call, a press that needs a word',
    told,
    press: 'Fill the form',
    answer: 'Everything is filled in but the passport numbers.',
    busy: true as const,
    asks: 'press' as const,
    calls: 'open' as const,
    until: 0,
  },
})
