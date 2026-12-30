/**
 * Settings, Voice: the languages the computer hears, each with its switch; the downloads they came
 * in, with what is on its way; and every other language, found by its name. A language is brought with
 * those that share its download, and the row says so before it is pressed.
 */
import type { VoiceLanguage, VoiceView } from '@localix-code/contracts'
import { SettingsRow, SettingsSection } from '@localix-code/ui-kit'
import { useMemo, useState } from 'react'

import { Button, IconButton } from '../controls/button.tsx'
import { SearchField } from '../controls/fields.tsx'
import { SwitchRow } from '../home/daemon-rows.tsx'
import { useHost } from '../host.tsx'
import { matchesQuery } from '../lib/paths.ts'
import {
  brought,
  everyLanguage,
  heardHere,
  isComing,
  isReady,
  megabytes,
  named,
  offered,
  packsFor,
} from './languages.ts'
import { AnswersSection, speechComing } from './answers-by.tsx'
import { useVoice } from './voice-context.tsx'
import { FAULTS } from './voice-faults.ts'

/** The languages that are here, each on or off; at least one stays on, as the microphone hears
 *  nothing without it. */
function Spoken({ view }: { readonly view: VoiceView }) {
  const host = useHost()
  const { languages } = view
  const here = heardHere(view)
  const rows = everyLanguage(view).filter(({ code }) => here.has(code))
  if (rows.length === 0) return null
  const toggle = (code: string): void => {
    const next = languages.includes(code)
      ? languages.filter((it) => it !== code)
      : [...languages, code]
    if (next.length > 0) host.post({ type: 'voice.languages', languages: next })
  }
  return (
    <SettingsSection
      title="Languages You Speak"
      description="The one you are speaking is found among these, so fewer is surer."
    >
      {rows.map(({ code, name }) => (
        <SwitchRow
          key={code}
          name={name}
          on={languages.includes(code)}
          toggle={() => toggle(code)}
        />
      ))}
    </SettingsSection>
  )
}

/** What was brought to the computer, and what is on its way. */
function Downloads({ view }: { readonly view: VoiceView }) {
  const host = useHost()
  const packs = [...view.packs.filter(isComing), ...view.packs.filter(isReady)]
  const speech = view.speech?.state.at === 'ready' || speechComing(view) ? view.speech : null
  if (packs.length === 0 && speech === null) return null
  return (
    <SettingsSection title="Downloads">
      {packs.map((pack) => (
        <SettingsRow key={pack.id} label={named(pack.languages)} hint={brought(pack)} inline>
          <IconButton
            icon={isReady(pack) ? 'trash' : 'cross'}
            label={`${isReady(pack) ? 'Remove' : 'Stop Downloading'} ${named(pack.languages)}`}
            onClick={() => host.post({ type: 'voice.remove', pack: pack.id })}
          />
        </SettingsRow>
      ))}
      {speech === null ? null : (
        <SettingsRow label="Voice for Answers" hint={brought(speech)} inline>
          <IconButton
            icon={speechComing(view) ? 'cross' : 'trash'}
            label={`${speechComing(view) ? 'Stop Downloading' : 'Remove'} the Voice for Answers`}
            onClick={() => host.post({ type: 'voice.speech', on: false })}
          />
        </SettingsRow>
      )}
    </SettingsSection>
  )
}

/** A language to bring, with what else comes in its download. */
function Other({ language, view }: { readonly language: VoiceLanguage; readonly view: VoiceView }) {
  const host = useHost()
  const pack = packsFor(view, [language.code])[0]
  if (pack === undefined) return null
  const { state } = pack
  const others = pack.languages.filter(({ code }) => code !== language.code)
  const comes = others.length === 0 ? '' : `with ${named(others)}, `
  const hint = state.at === 'failed' ? FAULTS[state.why] : `${comes}${megabytes(pack.size)}`
  return (
    <SettingsRow label={language.name} hint={hint} inline>
      <Button
        aria-label={`Add ${language.name}`}
        onClick={() => host.post({ type: 'voice.add', pack: pack.id, languages: [language.code] })}
      >
        {state.at === 'failed' ? 'Try Again' : 'Add'}
      </Button>
    </SettingsRow>
  )
}

export function VoiceSection() {
  const view = useVoice()?.view ?? null
  const [query, setQuery] = useState('')
  const rest = useMemo(() => {
    if (view === null) return []
    const here = new Set(
      view.packs
        .filter((pack) => isReady(pack) || isComing(pack))
        .flatMap(({ languages }) => languages.map(({ code }) => code)),
    )
    const first = offered(view, navigator.languages)
    const known = new Set(first.map(({ code }) => code))
    const all = [...first, ...everyLanguage(view).filter(({ code }) => !known.has(code))]
    return all.filter(({ code }) => !here.has(code))
  }, [view])
  if (view === null) return null
  const shown = rest.filter(({ code, name }) => matchesQuery(query, name, code))
  return (
    <>
      <Spoken view={view} />
      <AnswersSection view={view} />
      <Downloads view={view} />
      <SettingsSection
        title="Add a Language"
        actions={
          <SearchField query={query} set={setQuery} label="Search languages" hint="Search" />
        }
      >
        {shown.map((language) => (
          <Other key={language.code} language={language} view={view} />
        ))}
        {shown.length === 0 ? <p className="lx-quiet">No Matching Languages</p> : null}
      </SettingsSection>
    </>
  )
}
