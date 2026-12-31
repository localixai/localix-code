/**
 * The end of a download that was left to go on by itself: whoever went on with something else is told where they are by then that
 * they can speak, one press from their first words, or that the languages did not come, one press from asking again.
 */
import { useEffect, useState } from 'react'

import { useHost } from '../host.tsx'
import { showToast } from '../toast/store.ts'
import { useStepsOpen } from '../welcome/steps-open.ts'
import { awaited, came, takesTelling } from './comes-later.ts'
import { heardHere } from './languages.ts'
import { useVoice } from './voice-context.tsx'
import { FAULTS } from './voice-faults.ts'
import { bringLanguages, standsOf } from './voice-setup.ts'
import { VoiceDialog } from './voice-step.tsx'

export function VoiceCame() {
  const host = useHost()
  const view = useVoice()?.view
  const isBusy = useStepsOpen()
  const [tries, setTries] = useState(false)
  useEffect(() => {
    if (view === undefined || isBusy) return
    const stands = standsOf(view)
    const here = heardHere(view)
    // What was asked for just now the computer may have said nothing of yet.
    const isHere = awaited().some((code) => here.has(code))
    if (stands.at === 'coming' || (stands.at === 'ready' && !isHere) || !takesTelling()) return
    if (stands.at === 'ready') {
      came()
      showToast('You can speak now', 'done', {
        detail: 'Your languages are on your computer.',
        action: { label: 'Try It', run: () => setTries(true) },
      })
      return
    }
    showToast('Your languages did not come', 'calm', {
      detail: FAULTS[stands.why],
      action: { label: 'Try Again', run: () => bringLanguages(host, view, awaited()) },
    })
  }, [host, view, isBusy])
  return <VoiceDialog open={tries} at="words" close={() => setTries(false)} />
}
