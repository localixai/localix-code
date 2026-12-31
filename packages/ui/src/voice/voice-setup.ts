/**
 * One choice brings all of voice: the languages a person speaks, and with them the models that hear them and the one that answers
 * aloud, those we advise. Held here for the steps that ask it (`voice-step.tsx`), wherever they stand; what is chosen comes at one
 * press and goes on by itself.
 */
import type { VoicePack, VoiceView } from '@localix-code/contracts'
import { useState } from 'react'

import { useHost } from '../host.tsx'
import { heardHere, isComing, isReady, offered, packsFor } from './languages.ts'

export interface VoiceSetup {
  readonly view: VoiceView
  /** The languages chosen, by code, in the order they were. */
  readonly chosen: readonly string[]
  readonly toggle: (code: string) => void
  /** Every pack the choice needs, here or to bring. */
  readonly packs: readonly VoicePack[]
  /** The answers are to be read aloud. */
  readonly speaks: boolean
  readonly setSpeaks: (on: boolean) => void
  /** The bytes the choice is still to bring. */
  readonly size: number
  /** Something of it is on its way. */
  readonly comes: boolean
  /** Brings all that was chosen. */
  readonly bring: () => void
}

const isThere = (view: VoiceView): boolean =>
  view.speech?.state.at === 'ready' || view.speech?.state.at === 'coming'

const comesNow = (view: VoiceView): boolean =>
  view.speech?.state.at === 'coming' || view.packs.some(isComing)

/** The packs `chosen` is heard by: those here, then those to bring. */
function packsOf(view: VoiceView, chosen: readonly string[]): readonly VoicePack[] {
  const has = (pack: VoicePack) => pack.languages.some(({ code }) => chosen.includes(code))
  return [...view.packs.filter((pack) => isReady(pack) && has(pack)), ...packsFor(view, chosen)]
}

const sum = (sizes: readonly number[]): number => sizes.reduce((all, one) => all + one, 0)

/** The choice as it begins: what there is, or, on a computer that hears nothing yet, the device's own first language. */
export function useVoiceSetup(view: VoiceView): VoiceSetup {
  const host = useHost()
  const [chosen, setChosen] = useState<readonly string[]>(() =>
    view.languages.length > 0
      ? view.languages
      : offered(view, navigator.languages.slice(0, 1)).map(({ code }) => code),
  )
  // The voice comes with the languages, unless the person leaves it out; the button says the bytes of both.
  const [wanted, setSpeaks] = useState(true)
  const speaks = view.speech !== null && (wanted || isThere(view))
  const packs = packsOf(view, chosen)
  const missing = packs.filter((pack) => !isReady(pack))
  const here = heardHere(view)
  const bring = (): void => {
    if (speaks && !isThere(view)) host.post({ type: 'voice.speech', on: true })
    const kept = chosen.filter((code) => here.has(code))
    if (kept.length > 0 && kept.join() !== view.languages.join())
      host.post({ type: 'voice.languages', languages: kept })
    for (const { id, languages } of missing) {
      const mine = languages.map(({ code }) => code).filter((code) => chosen.includes(code))
      host.post({ type: 'voice.add', pack: id, languages: mine })
    }
  }
  return {
    view,
    chosen,
    toggle: (code) =>
      setChosen((now) => (now.includes(code) ? now.filter((it) => it !== code) : [...now, code])),
    packs,
    speaks,
    setSpeaks,
    size:
      sum(missing.map((pack) => pack.size)) +
      (speaks && !isThere(view) ? (view.speech?.size ?? 0) : 0),
    comes: comesNow(view),
    bring,
  }
}
