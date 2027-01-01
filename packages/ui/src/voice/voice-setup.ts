/**
 * One choice brings all of voice: the languages a person speaks, and with them the models that hear them and the one that answers
 * aloud, those we advise. Held here for the steps that ask it (`voice-step.tsx`), wherever they stand; what is chosen comes at one
 * press and goes on by itself, what hears first (localixd keeps the voice for answers waiting till then).
 */
import type { VoiceMissing, VoicePack, VoiceView } from '@localix-code/contracts'
import { useState } from 'react'

import type { UiHost } from '../host.tsx'
import { useHost } from '../host.tsx'
import { awaited, comesLater } from './comes-later.ts'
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
  /** The bytes the choice is still to bring, those on their way left out. */
  readonly size: number
  /** Whether it can be spoken by now. */
  readonly stands: Stands
  /** Brings all that was chosen. */
  readonly bring: () => void
  /** The person has said their first words here. */
  readonly isHeard: boolean
  readonly setHeard: (is: boolean) => void
}

export type Stands =
  | { readonly at: 'coming' }
  | { readonly at: 'failed'; readonly why: VoiceMissing }
  | { readonly at: 'ready' }

/** Where the languages stand: `asked`, the packs this page has asked for; `isTold`, the computer has said something since, so one
 *  that is not even on its way was taken away. */
export function standsOf(view: VoiceView, asked: readonly string[] = [], isTold = false): Stands {
  const { engine, packs, languages } = view
  const mine = packs.filter(({ id }) => asked.includes(id))
  const isGone = mine.some(({ state }) => state.at === 'absent')
  if (engine.at === 'coming' || packs.some(isComing) || (isGone && !isTold)) return { at: 'coming' }
  if (isGone) return { at: 'failed', why: 'stopped' }
  const states = [engine, ...(languages.length === 0 ? packs : mine).map(({ state }) => state)]
  const [why] = states.flatMap((state) => (state.at === 'failed' ? [state.why] : []))
  return why === undefined ? { at: 'ready' } : { at: 'failed', why }
}

const isThere = (view: VoiceView): boolean =>
  view.speech?.state.at === 'ready' || view.speech?.state.at === 'coming'

/** The packs `chosen` is heard by: those here, then those to bring. */
function packsOf(view: VoiceView, chosen: readonly string[]): readonly VoicePack[] {
  const has = (pack: VoicePack) => pack.languages.some(({ code }) => chosen.includes(code))
  return [...view.packs.filter((pack) => isReady(pack) && has(pack)), ...packsFor(view, chosen)]
}

/** Turns on those of `chosen` that are here and asks for the others; the packs it asked for. */
export function bringLanguages(
  host: UiHost,
  view: VoiceView,
  chosen: readonly string[],
): readonly string[] {
  const here = heardHere(view)
  const kept = chosen.filter((code) => here.has(code))
  if (kept.length > 0 && kept.join() !== view.languages.join())
    host.post({ type: 'voice.languages', languages: kept })
  const missing = packsOf(view, chosen).filter((pack) => !isReady(pack))
  for (const { id, languages } of missing) {
    const mine = languages.map(({ code }) => code).filter((code) => chosen.includes(code))
    host.post({ type: 'voice.add', pack: id, languages: mine })
  }
  if (missing.length > 0) comesLater(chosen)
  return missing.map(({ id }) => id)
}

const sum = (sizes: readonly number[]): number => sizes.reduce((all, one) => all + one, 0)

/** The languages the choice begins with: those on their way, those there are, or, on a computer that hears nothing yet, the
 *  device's own first. */
function firstChosen(view: VoiceView): readonly string[] {
  if (awaited().length > 0) return awaited()
  if (view.languages.length > 0) return view.languages
  return offered(view, navigator.languages.slice(0, 1)).map(({ code }) => code)
}

/** Where nothing is heard yet, what is on its way already is waited for too: another window may have asked for it. */
const comingFirst = (view: VoiceView): readonly string[] =>
  view.languages.length > 0 ? [] : view.packs.filter(isComing).map(({ id }) => id)

export function useVoiceSetup(view: VoiceView): VoiceSetup {
  const host = useHost()
  const [chosen, setChosen] = useState<readonly string[]>(() => firstChosen(view))
  // The voice comes with the languages, unless the person leaves it out; the button says the bytes of both.
  const [wanted, setSpeaks] = useState(true)
  const speaks = view.speech !== null && (wanted || isThere(view))
  // With what was known as it was asked for: the next word of the computer is of that too.
  const [asked, setAsked] = useState(() => ({ packs: comingFirst(view), of: view }))
  const [isHeard, setHeard] = useState(false)
  const packs = packsOf(view, chosen)
  const away = packs.filter((pack) => !isReady(pack) && !isComing(pack))
  const bring = (): void => {
    setAsked({ packs: bringLanguages(host, view, chosen), of: view })
    if (speaks && !isThere(view)) host.post({ type: 'voice.speech', on: true })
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
      sum(away.map((pack) => pack.size)) +
      (speaks && !isThere(view) ? (view.speech?.size ?? 0) : 0),
    stands: standsOf(view, asked.packs, view !== asked.of),
    isHeard,
    setHeard,
    bring,
  }
}
