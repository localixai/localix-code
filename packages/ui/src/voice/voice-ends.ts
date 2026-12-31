/**
 * What a voice came to by itself, the person's or the computer's, said to the person: one toast, for every host but the small
 * window over another app, which has no room for one and says it in its own line (`Small.fell`).
 */
import type { VoiceEnd } from '@localix-code/contracts'

import { showToast } from '../toast/store.ts'
import { allowWing, canAllow } from '../wing/wing-on.ts'

/** Why the person is heard no more; `unsaid`, an answer on a call could not be said aloud. */
export type Fell = VoiceEnd | 'unsaid'

/** Why it ended, to a person. */
const SAYS: { readonly [E in Fell]: readonly [text: string, detail: string] } = {
  offline: ['The computer went away', 'What was heard until then is in the message.'],
  damaged: ['The language did not load', 'Remove it in Settings, Voice, and add it again.'],
  space: ['No room on the computer', 'Free some space there and try again.'],
  unsupported: ['This computer cannot hear speech', 'Its system is not supported yet.'],
  broken: ['Listening stopped', 'What was heard until then is in the message.'],
  silent: ['Nothing was heard', 'Check which microphone the system uses.'],
  'microphone-refused': [
    'The microphone is not allowed',
    'Allow it in the system’s privacy settings and try again.',
  ],
  'no-microphone': ['No microphone found', 'Connect one and try again.'],
  'too-long': ['Ten minutes is the most at once', 'What was heard is in the message.'],
  unsaid: ['The answer was not read aloud', 'It is in the chat. The call goes on.'],
}

export const wordsOf = (why: Fell): readonly [text: string, detail: string] => SAYS[why]

export function sayEnd(why: Fell): void {
  const [text, detail] = wordsOf(why)
  const isMended = why === 'microphone-refused' && canAllow()
  const action = isMended ? { label: 'Allow…', run: () => allowWing('hears') } : undefined
  // The answer itself is there to read: nothing is wrong with it.
  showToast(text, why === 'unsaid' ? 'calm' : 'error', { detail, action })
}
