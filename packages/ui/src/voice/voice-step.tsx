/**
 * Voice asked once, the first run's step (TERM-201), and the same dialog where the microphone is
 * pressed with no language yet: what it does in a sentence, the languages, Download. The download
 * goes on by itself, so the dialog can be put away at any moment; left open, it says when the first
 * word can be spoken.
 */
import type { VoiceView } from '@localix-code/contracts'
import { useState } from 'react'

import { Button } from '../controls/button.tsx'
import { Dialog } from '../controls/dialog.tsx'
import { usePageFlag } from '../flags.tsx'
import { askSettings } from '../home/settings-at.ts'
import { useHost } from '../host.tsx'
import type { AnswersBy } from '../lib/preferences.ts'
import { setPreference } from '../lib/preferences.ts'
import { useSlots } from '../slots.tsx'
import { AnswersPick, SpeechComing, speechComing, speechToBring } from './answers-by.tsx'
import { LanguageRows, PackComing, packsComing, useLanguageChoice } from './language-choice.tsx'
import { megabytes } from './languages.ts'
import type { VoiceHere } from './voice-context.tsx'
import { useVoice } from './voice-context.tsx'

/** The flag that marks the step answered, for every client of the computer. */
const VOICE_FLAG = 'voice-step'

const WHAT =
  'Say a message instead of typing it. Your computer turns speech into text itself; the recording never leaves your devices.'

const READY =
  'Press the microphone in the message field and speak. Press it and hold to talk only while it is held.'

/** The choice of languages and of who answers, and the ask that brings them. */
function useBringing(view: VoiceView) {
  const host = useHost()
  const choice = useLanguageChoice(view)
  const [by, setBy] = useState<AnswersBy>('female')
  const speech = speechToBring(view, by)
  const bring = (): void => {
    if (view.speech !== null) setPreference('answersBy', by)
    if (speech > 0) host.post({ type: 'voice.speech', on: true })
    for (const { id, languages } of choice.packs) {
      const mine = languages.map(({ code }) => code).filter((code) => choice.chosen.includes(code))
      host.post({ type: 'voice.add', pack: id, languages: mine })
    }
  }
  const rows = (
    <>
      <LanguageRows view={view} choice={choice} />
      <AnswersPick view={view} by={by} set={setBy} />
    </>
  )
  return { rows, bring, brings: choice.packs.length > 0, size: megabytes(choice.size + speech) }
}

const isAnyComing = (view: VoiceView): boolean =>
  packsComing(view).length > 0 || speechComing(view) !== null

/** Everything that is on its way. */
const Coming = ({ view }: { readonly view: VoiceView }) => (
  <>
    {packsComing(view).map((pack) => (
      <PackComing key={pack.id} pack={pack} />
    ))}
    <SpeechComing view={view} />
  </>
)

/** The extensions' welcome has the same as a step of its own (`welcome/welcome.tsx`). */
export function VoiceWelcome() {
  const here = useVoice()
  return here === null ? null : <WelcomeBody view={here.view} />
}

function WelcomeBody({ view }: { readonly view: VoiceView }) {
  const { rows, bring, brings, size } = useBringing(view)
  const comes = isAnyComing(view)
  return (
    <>
      <h1 id="lx-welcome-title" className="lx-welcome-title">
        Speak your messages
      </h1>
      <p className="lx-welcome-lead">{WHAT}</p>
      <div className="lx-voice-welcome">
        {comes ? <Coming view={view} /> : rows}
        {!comes && brings ? <Button block onClick={bring}>{`Download ${size}`}</Button> : null}
      </div>
    </>
  )
}

function Asking({ here, close }: { readonly here: VoiceHere; readonly close: () => void }) {
  const { view } = here
  const { small } = useSlots()
  const settings = small?.settings ?? (() => askSettings('voice'))
  const ready = small?.ready ?? READY
  const { rows, bring: ask, brings, size } = useBringing(view)
  const comes = isAnyComing(view)
  const [asked, setAsked] = useState(false)
  const isReady = asked && !comes && view.languages.length > 0
  const bring = (): void => {
    ask()
    setAsked(true)
  }
  if (isReady)
    return (
      <Dialog
        open
        solo
        tone="neutral"
        icon="mic"
        title="Voice Is Ready"
        detail={ready}
        yes="Done"
        onYes={close}
        onClose={close}
      />
    )
  return (
    <Dialog
      open
      tone="neutral"
      icon="mic"
      title="Speak Your Messages"
      detail={WHAT}
      yes={comes ? 'Continue in Background' : `Download ${size}`}
      no={comes ? 'Close' : 'Not Now'}
      solo={comes}
      off={!comes && !brings}
      body={
        comes ? (
          <Coming view={view} />
        ) : (
          <>
            {rows}
            <button
              type="button"
              className="lx-link-button lx-voice-others"
              onClick={() => {
                close()
                settings()
              }}
            >
              Other languages
            </button>
          </>
        )
      }
      onYes={comes ? close : bring}
      onClose={close}
    />
  )
}

/** The dialog, wherever it is asked for. */
export function VoiceDialog(props: { readonly open: boolean; readonly close: () => void }) {
  const here = useVoice()
  return here !== null && props.open ? <Asking here={here} close={props.close} /> : null
}

/** The first run's step: once, on a computer that has no language yet. */
export function VoiceStep() {
  const here = useVoice()
  const answered = usePageFlag(VOICE_FLAG)
  const [open, setOpen] = useState(true)
  const first = answered.known && !answered.on && here?.view.languages.length === 0
  const [began, setBegan] = useState(false)
  if (first && !began) setBegan(true)
  if (!began) return null
  const close = (): void => {
    answered.set(true)
    setOpen(false)
  }
  return <VoiceDialog open={open} close={close} />
}
