/**
 * Which languages a person speaks, asked in few words: the device's own and English as rows with a
 * switch, and a way to all the others. The same rows in the first run's step and where the
 * microphone is pressed before any language is here. What was chosen comes while the person goes on.
 */
import type { VoicePack, VoiceView } from '@localix-code/contracts'
import { useState } from 'react'

import { ProgressBar } from '../controls/progress-bar.tsx'
import { SwitchRow } from '../home/daemon-rows.tsx'
import { brought, heardHere, isComing, named, offered, packsFor } from './languages.ts'

export interface LanguageChoice {
  readonly chosen: readonly string[]
  readonly toggle: (code: string) => void
  /** What the choice brings; none where all of it is here. */
  readonly packs: readonly VoicePack[]
  readonly size: number
}

/** The choice, on the device's first language and English at first. */
export function useLanguageChoice(view: VoiceView): LanguageChoice {
  const [chosen, setChosen] = useState<readonly string[]>(() => {
    const here = heardHere(view)
    const first = offered(view, navigator.languages.slice(0, 1)).map(({ code }) => code)
    return here.size > 0 ? view.languages : first
  })
  const packs = packsFor(view, chosen)
  return {
    chosen,
    toggle: (code) =>
      setChosen((now) => (now.includes(code) ? now.filter((it) => it !== code) : [...now, code])),
    packs,
    size: packs.reduce((sum, pack) => sum + pack.size, 0),
  }
}

export function LanguageRows(props: { readonly view: VoiceView; readonly choice: LanguageChoice }) {
  const { view, choice } = props
  return (
    <div className="lx-voice-choice">
      {offered(view, [...view.languages, ...navigator.languages]).map(({ code, name }) => (
        <SwitchRow
          key={code}
          name={name}
          on={choice.chosen.includes(code)}
          toggle={() => choice.toggle(code)}
        />
      ))}
    </div>
  )
}

/** A pack on its way: what it brings, how far it is. */
export function PackComing({ pack }: { readonly pack: VoicePack }) {
  const { state } = pack
  if (state.at !== 'coming') return null
  return (
    <div className="lx-voice-coming">
      <span className="lx-voice-coming-words">
        <span>{named(pack.languages)}</span>
        <span className="lx-voice-bytes">{brought(pack)}</span>
      </span>
      <ProgressBar share={state.got / state.size} label={`Downloading ${named(pack.languages)}`} />
    </div>
  )
}

export const packsComing = (view: VoiceView): readonly VoicePack[] => view.packs.filter(isComing)
