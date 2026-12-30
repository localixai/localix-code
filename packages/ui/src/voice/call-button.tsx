/**
 * The way to a call, beside the microphone (`voice-button.tsx`): the one writes a message down, the other talks until it is
 * ended.
 */
import type { SessionId } from '@localix-code/contracts'

import { IconButton } from '../controls/button.tsx'
import { beginCall, useCallOf } from './call.ts'
import { useVoice } from './voice-context.tsx'

export function CallButton({ session }: { readonly session: SessionId }) {
  const here = useVoice()
  const isOn = useCallOf(session) !== null
  // On a call its own buttons stand over the field (`call-strip.tsx`).
  if (isOn || here === null || here.view.languages.length === 0) return null
  return (
    <IconButton
      icon="call"
      label="Call"
      title="Call: talk with no hands until you hang up"
      onClick={() => beginCall(session)}
    />
  )
}
