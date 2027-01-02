/**
 * The end of a download that was left to go on by itself: whoever went on with something else is told where they are by then that
 * they can speak, one press from their first words, or that the languages did not come, one press from asking again.
 */
import type { VoicePack } from '@localix-code/contracts'
import { useEffect, useState } from 'react'

import { useHost } from '../host.tsx'
import { showToast } from '../toast/store.ts'
import { useStepsOpen } from '../welcome/steps-open.ts'
import { awaited, begins, came, haveBegun, takesTelling } from './comes-later.ts'
import { isComing, packsFor } from './languages.ts'
import { useVoice } from './voice-context.tsx'
import { FAULTS } from './voice-faults.ts'
import { bringLanguages, standsOf } from './voice-setup.ts'
import { VoiceDialog } from './voice-step.tsx'

const idOf = ({ id }: VoicePack): string => id

export function VoiceCame() {
  const host = useHost()
  const view = useVoice()?.view
  const isBusy = useStepsOpen()
  const [tries, setTries] = useState(false)
  useEffect(() => {
    if (view === undefined) return
    begins(view.packs.filter(isComing).map(idOf))
    if (isBusy) return
    // Of what was asked for alone: a language that is here already says nothing of the next one.
    const missing = packsFor(view, awaited())
    const gone = missing.filter(({ state }) => state.at === 'absent')
    const stands = standsOf(view, missing.map(idOf), haveBegun(gone.map(idOf)))
    if (!takesTelling(stands.at) || stands.at === 'coming') return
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
