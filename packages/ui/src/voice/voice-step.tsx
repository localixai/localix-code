/**
 * Voice asked once, the first run's step (TERM-201), and the same dialog where the microphone is
 * pressed with no language yet: what it does in a sentence, the languages, Download. The download
 * goes on by itself, so the dialog can be put away at any moment; left open, it says when the first
 * word can be spoken.
 */
import type { VoiceView } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useState } from 'react'

import { Button } from '../controls/button.tsx'
import { Dialog } from '../controls/dialog.tsx'
import { usePageFlag } from '../flags.tsx'
import { askSettings } from '../home/settings-at.ts'
import { useHost } from '../host.tsx'
import type { AnswersBy } from '../lib/preferences.ts'
import { preferences, setPreference } from '../lib/preferences.ts'
import { useSlots } from '../slots.tsx'
import { SpeechComing, speechComing, speechToBring } from './answers-by.tsx'
import { LanguageRows, PackComing, packsComing, useLanguageChoice } from './language-choice.tsx'
import { heardHere, megabytes } from './languages.ts'
import type { VoiceHere } from './voice-context.tsx'
import { useVoice } from './voice-context.tsx'
import { VoicePick } from './voice-pick.tsx'

/** The flag that marks the step answered, for every client of the computer. */
const VOICE_FLAG = 'voice-step'

const WHAT =
  'Say a message instead of typing it, and hear the answer on a call. Your computer does both itself: no recording leaves your devices.'

const READY =
  'Press the microphone in the message field and speak. Press it and hold to talk only while it is held.'

/** The choice of languages and of who answers, and the ask that brings them; one gone through again begins with what there is. */
function useBringing(view: VoiceView, again = false) {
  const host = useHost()
  const choice = useLanguageChoice(view)
  const [by, setBy] = useState<AnswersBy>(() => (again ? preferences().answersBy : 'female'))
  const speech = speechToBring(view, by)
  const here = heardHere(view)
  const bring = (): void => {
    if (view.speech !== null) setPreference('answersBy', by)
    if (speech > 0) host.post({ type: 'voice.speech', on: true })
    const kept = choice.chosen.filter((code) => here.has(code))
    if (kept.length > 0 && kept.join() !== view.languages.join())
      host.post({ type: 'voice.languages', languages: kept })
    for (const { id, languages } of choice.packs) {
      const mine = languages.map(({ code }) => code).filter((code) => choice.chosen.includes(code))
      host.post({ type: 'voice.add', pack: id, languages: mine })
    }
  }
  const rows = (
    <>
      <VoiceGroup name="You Speak">
        <LanguageRows view={view} choice={choice} />
      </VoiceGroup>
      {view.speech === null ? null : (
        <VoiceGroup name="Answers Are Read By">
          <VoicePick by={by} set={setBy} languages={choice.chosen} />
        </VoiceGroup>
      )}
    </>
  )
  const bytes = choice.size + speech
  return { rows, bring, brings: bytes > 0, size: megabytes(bytes), hears: choice.chosen.length > 0 }
}

const VoiceGroup = (props: { readonly name: string; readonly children: ReactNode }) => (
  <section className="lx-voice-group">
    <h3 className="lx-voice-group-name">{props.name}</h3>
    {props.children}
  </section>
)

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
        Speak, and hear the answer
      </h1>
      <p className="lx-welcome-lead">{WHAT}</p>
      <div className="lx-voice-welcome">
        {comes ? <Coming view={view} /> : rows}
        {!comes && brings ? <Button block onClick={bring}>{`Download ${size}`}</Button> : null}
      </div>
    </>
  )
}

function Asking(props: {
  readonly here: VoiceHere
  readonly close: () => void
  readonly again: boolean
}) {
  const { here, close, again } = props
  const { view } = here
  const { small } = useSlots()
  const settings = small?.settings ?? (() => askSettings('voice'))
  const ready = small?.ready ?? READY
  const { rows, bring: ask, brings, size, hears } = useBringing(view, again)
  const comes = isAnyComing(view)
  const [asked, setAsked] = useState(false)
  const isReady = asked && !comes && view.languages.length > 0
  const bring = (): void => {
    ask()
    // Everything chosen is here already: there is nothing to wait for.
    if (brings) setAsked(true)
    else close()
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
      title="Speak, and Hear the Answer"
      detail={WHAT}
      yes={comes ? 'Continue in Background' : brings ? `Download ${size}` : 'Done'}
      no={comes ? 'Close' : again ? 'Cancel' : 'Not Now'}
      solo={comes}
      off={!comes && !hears}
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
export function VoiceDialog(props: {
  readonly open: boolean
  readonly close: () => void
  /** It was answered before, and is gone through once more. */
  readonly again?: boolean
}) {
  const here = useVoice()
  return here !== null && props.open ? (
    <Asking here={here} close={props.close} again={props.again === true} />
  ) : null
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
