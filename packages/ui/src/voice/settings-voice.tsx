/**
 * Settings, Voice: the languages a person speaks, each with its switch, and the way to add one, which is the first steps' own
 * (`voice-step.tsx`): a language brings the models it needs. Under them the voice that answers, and what was downloaded, each
 * with who made it.
 */
import type { VoiceStand, VoiceView } from '@localix-code/contracts'
import { SettingsRow, SettingsSection } from '@localix-code/ui-kit'
import { useState } from 'react'

import { Button, IconButton } from '../controls/button.tsx'
import { SwitchRow } from '../controls/setting-rows.tsx'
import { useHost } from '../host.tsx'
import { AnswersSection } from './answers-by.tsx'
import { forgone } from './comes-later.ts'
import { brought, everyLanguage, heardHere, named } from './languages.ts'
import { ModelBy } from './step-models.tsx'
import { useMayBring, useVoice } from './voice-context.tsx'
import { FAULTS } from './voice-faults.ts'
import { VoiceDialog } from './voice-step.tsx'

/** The languages that are here, each on or off; at least one stays on, as the microphone hears
 *  nothing without it. */
function Spoken({ view }: { readonly view: VoiceView }) {
  const host = useHost()
  const mayBring = useMayBring()
  const [adds, setAdds] = useState(false)
  const { languages } = view
  const here = heardHere(view)
  const rows = everyLanguage(view).filter(({ code }) => here.has(code))
  const toggle = (code: string): void => {
    const next = languages.includes(code)
      ? languages.filter((it) => it !== code)
      : [...languages, code]
    if (next.length > 0) host.post({ type: 'voice.languages', languages: next })
  }
  return (
    <SettingsSection
      title="Languages You Speak"
      description={
        rows.length === 0
          ? 'What each one needs is downloaded with it.'
          : 'The one you are speaking is found among these, so fewer is surer.'
      }
      actions={mayBring ? <Button onClick={() => setAdds(true)}>Add a Language…</Button> : null}
    >
      {rows.map(({ code, name }) => (
        <SwitchRow
          key={code}
          name={name}
          on={languages.includes(code)}
          toggle={() => toggle(code)}
        />
      ))}
      <VoiceDialog open={adds} close={() => setAdds(false)} />
    </SettingsSection>
  )
}

/** The order downloads stand in: on their way, stopped, here. */
const ORDER: { readonly [A in VoiceStand['at']]: number } = {
  coming: 0,
  failed: 1,
  ready: 2,
  absent: 3,
}

/** What was brought to the computer, what is on its way, and what did not come. */
function Downloads({ view }: { readonly view: VoiceView }) {
  const host = useHost()
  const mayBring = useMayBring()
  const { speech, hears } = view
  const all = [
    ...view.packs.map(({ id, languages, size, state }) => ({
      key: id,
      name: named(languages),
      model: hears,
      size,
      state,
      again: () =>
        host.post({ type: 'voice.add', pack: id, languages: languages.map(({ code }) => code) }),
      remove: () => {
        forgone(languages.map(({ code }) => code))
        host.post({ type: 'voice.remove', pack: id })
      },
    })),
    ...(speech === null
      ? []
      : [
          {
            ...speech,
            key: 'speech',
            name: 'Voice for Answers',
            again: () => host.post({ type: 'voice.speech', on: true }),
            remove: () => host.post({ type: 'voice.speech', on: false }),
          },
        ]),
  ]
  const shown = all
    .filter(({ state }) => state.at !== 'absent')
    .toSorted((a, b) => ORDER[a.state.at] - ORDER[b.state.at])
  if (shown.length === 0) return null
  return (
    <SettingsSection title="Downloads">
      {shown.map(({ key, name, model, size, state, again, remove }) => (
        <SettingsRow
          key={key}
          label={name}
          hint={
            state.at === 'failed' ? (
              FAULTS[state.why]
            ) : state.at === 'coming' ? (
              brought({ size, state })
            ) : model === null ? null : (
              <ModelBy model={model} />
            )
          }
          inline
        >
          {!mayBring ? null : state.at === 'failed' ? (
            <Button aria-label={`Try ${name} Again`} onClick={again}>
              Try Again
            </Button>
          ) : (
            <IconButton
              icon={state.at === 'ready' ? 'trash' : 'cross'}
              label={`${state.at === 'ready' ? 'Remove' : 'Stop Downloading'} ${name}`}
              onClick={remove}
            />
          )}
        </SettingsRow>
      ))}
    </SettingsSection>
  )
}

export function VoiceSection() {
  const view = useVoice()?.view ?? null
  if (view === null) return null
  return (
    <>
      <Spoken view={view} />
      <AnswersSection view={view} />
      <Downloads view={view} />
    </>
  )
}
