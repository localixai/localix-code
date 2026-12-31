/**
 * What the chosen languages bring, the models we advise for them: what hears the person, and what answers aloud, by a woman or a
 * man, each with who made it, its licence and what it is to download. Once it is on its way the same step says how far it has
 * come.
 */
import type { VoiceModel, VoicePack, VoiceStand } from '@localix-code/contracts'
import { SettingsRow } from '@localix-code/ui-kit'
import type { ReactNode } from 'react'

import { SwitchRow } from '../home/daemon-rows.tsx'
import { setPreference, usePreferences } from '../lib/preferences.ts'
import { StepWords } from '../welcome/steps-frame.tsx'
import { Coming } from './coming.tsx'
import { brought, everyLanguage, named } from './languages.ts'
import { FAULTS } from './voice-faults.ts'
import { VoicePick } from './voice-pick.tsx'
import type { VoiceSetup } from './voice-setup.ts'

/** Who made a model, on its own page, and its licence. */
export const ModelBy = ({ model }: { readonly model: VoiceModel }) => (
  <>
    <a href={model.page} target="_blank" rel="noreferrer">
      {`${model.name} by ${model.maker}`}
    </a>
    {`, ${model.license}`}
  </>
)

const standOf = (state: VoiceStand, size: number): string =>
  state.at === 'ready' ? 'On Your Computer' : brought({ size, state })

function Hears({ pack, model }: { readonly pack: VoicePack; readonly model: VoiceModel | null }) {
  const { state, size } = pack
  const by = model === null ? null : <ModelBy model={model} />
  return (
    <SettingsRow
      label={named(pack.languages)}
      hint={state.at === 'failed' ? FAULTS[state.why] : by}
      inline
    >
      <span className="lx-voice-bytes">{standOf(state, size)}</span>
    </SettingsRow>
  )
}

function Answers({ setup }: { readonly setup: VoiceSetup }) {
  const { view, chosen, speaks, setSpeaks } = setup
  const { answersBy } = usePreferences()
  const { speech } = view
  if (speech === null) return null
  const { state, size, model } = speech
  const silent = everyLanguage(view).filter(
    ({ code }) => chosen.includes(code) && !speech.languages.includes(code),
  )
  return (
    <>
      {state.at === 'ready' ? null : (
        <SwitchRow
          name="Read answers aloud on a call"
          on={speaks}
          toggle={() => setSpeaks(!speaks)}
        />
      )}
      {speaks ? (
        <>
          <SettingsRow
            label="Voice for Answers"
            hint={
              state.at === 'failed' ? (
                FAULTS[state.why]
              ) : model === null ? null : (
                <ModelBy model={model} />
              )
            }
            inline
          >
            <span className="lx-voice-bytes">{standOf(state, size)}</span>
          </SettingsRow>
          <VoicePick
            by={answersBy}
            set={(by) => setPreference('answersBy', by)}
            languages={chosen}
          />
          {silent.length === 0 ? null : (
            <p className="lx-quiet">{`In ${named(silent)} answers are only written: this voice does not speak it yet.`}</p>
          )}
        </>
      ) : null}
    </>
  )
}

const Group = (props: { readonly name: string; readonly children: ReactNode }) => (
  <section className="lx-voice-group" aria-label={props.name}>
    <h2 className="lx-voice-group-name">{props.name}</h2>
    {props.children}
  </section>
)

export function ModelsStep({ setup }: { readonly setup: VoiceSetup }) {
  const { view, packs, comes } = setup
  return (
    <>
      <StepWords
        title={comes ? 'Your Languages Are Coming' : 'Models for Your Languages'}
        lead={
          comes
            ? 'You can go on: this happens by itself.'
            : 'Those we advise, from the people who made them. They work on your computer: no recording leaves your devices.'
        }
      />
      <div className="lx-voice-welcome">
        {comes ? (
          <Coming view={view} />
        ) : (
          <>
            <Group name="Hears You">
              {packs.map((pack) => (
                <Hears key={pack.id} pack={pack} model={view.hears} />
              ))}
            </Group>
            {view.speech === null ? null : (
              <Group name="Answers You">
                <Answers setup={setup} />
              </Group>
            )}
          </>
        )}
      </div>
    </>
  )
}
