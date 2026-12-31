/**
 * A window's first steps: the welcome over it, once its computer has its agent, and once more at the person's word in Settings.
 * Who has been through an earlier start is asked only what it did not have: the languages, on a computer that hears nothing yet.
 */
import { useState } from 'react'

import { usePageFlag } from '../flags.tsx'
import { REMOTE_FLAGS } from '../machines/remote-access.tsx'
import { useSlots } from '../slots.tsx'
import { useVoice } from '../voice/voice-context.tsx'
import { VOICE_FLAG, VoiceDialog } from '../voice/voice-step.tsx'
import type { Product } from '../welcome/products.ts'
import { welcomeFlag } from '../welcome/use-welcome.ts'
import { WelcomeOver } from '../welcome/welcome.tsx'
import { goThroughAgain, useAgain } from './again.ts'

type Due = 'all' | 'voice' | null

/** What is due now, of what was seen and answered before. */
function useDue(here: Product): Due {
  const seen = usePageFlag(welcomeFlag(here))
  const remote = usePageFlag(REMOTE_FLAGS.step)
  const voice = usePageFlag(VOICE_FLAG)
  const hearsNothing = useVoice()?.view.languages.length === 0
  if (!seen.known) return null
  if (!seen.on && !(here === 'desktop' && remote.on)) return 'all'
  return hearsNothing && !voice.on ? 'voice' : null
}

export function FirstSteps({ here }: { readonly here: Product }) {
  // A browser shows the same window, and is none of the places the app is got for.
  const browser = useSlots().app === undefined
  const again = useAgain()
  const due = useDue(here)
  const seen = usePageFlag(welcomeFlag(here))
  const voice = usePageFlag(VOICE_FLAG)
  // What began stands to its end, whatever is answered along it.
  const [stands, setStands] = useState<Due>(null)
  const [over, setOver] = useState(false)
  if (stands === null && !over && due !== null) setStands(due)
  const done = (): void => {
    goThroughAgain(false)
    seen.set(true)
    setStands(null)
    setOver(true)
  }
  if (again) return <WelcomeOver {...{ here, browser, done }} again />
  if (stands === 'all') return <WelcomeOver {...{ here, browser, done }} />
  const heard = (): void => {
    voice.set(true)
    setStands(null)
    setOver(true)
  }
  return stands === 'voice' ? <VoiceDialog open close={heard} /> : null
}
