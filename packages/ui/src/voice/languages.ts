/**
 * The languages a person picks from, over the packs they come in: a language is one row whichever
 * packs hold it, the packs brought for a choice are the fewest that cover it, and what the device
 * itself speaks is offered first. Pure.
 */
import type { VoiceLanguage, VoicePack, VoiceView } from '@localix-code/contracts'

const has = (pack: VoicePack, code: string): boolean =>
  pack.languages.some((language) => language.code === code)

export const isReady = (pack: VoicePack): boolean => pack.state.at === 'ready'
export const isComing = (pack: VoicePack): boolean => pack.state.at === 'coming'

/** Every language there is, once each, by its name. */
export function everyLanguage(view: VoiceView): readonly VoiceLanguage[] {
  const all = new Map(
    view.packs.flatMap((pack) => pack.languages.map((language) => [language.code, language])),
  )
  return [...all.values()].toSorted((a, b) => a.name.localeCompare(b.name, 'en'))
}

/** The languages the computer can hear now. */
export const heardHere = (view: VoiceView): ReadonlySet<string> =>
  new Set(view.packs.filter(isReady).flatMap((pack) => pack.languages.map(({ code }) => code)))

/** The packs to bring so `codes` can all be spoken: each time the one that has most of what is
 *  still missing, those on their way first, then the order the computer lists them in. */
export function packsFor(view: VoiceView, codes: readonly string[]): readonly VoicePack[] {
  const here = heardHere(view)
  let missing = codes.filter((code) => !here.has(code))
  const chosen: VoicePack[] = []
  while (missing.length > 0) {
    const share = (pack: VoicePack): number =>
      missing.filter((code) => has(pack, code)).length * 2 + (isComing(pack) ? 1 : 0)
    const best = view.packs.reduce<VoicePack | null>(
      (most, pack) => (share(pack) > (most === null ? 1 : share(most)) ? pack : most),
      null,
    )
    if (best === null) break
    chosen.push(best)
    missing = missing.filter((code) => !has(best, code))
  }
  return chosen
}

/** The device's own languages that can be spoken, in its order, English after them. */
export function offered(view: VoiceView, device: readonly string[]): readonly VoiceLanguage[] {
  const all = new Map(everyLanguage(view).map((language) => [language.code, language]))
  const codes = [...device.map((tag) => tag.toLowerCase().split('-')[0] ?? ''), 'en']
  return [...new Set(codes)].flatMap((code) => all.get(code) ?? []).slice(0, 4)
}

/** What a language calls itself, where that is not its English name; null where the system does not know it. */
export function ownName({ code, name }: VoiceLanguage): string | null {
  // A language the system does not write in would be named in the system's own.
  if (Intl.DisplayNames.supportedLocalesOf([code]).length === 0) return null
  const own = new Intl.DisplayNames([code], { type: 'language', fallback: 'none' }).of(code)
  if (own === undefined) return null
  const [first = '', ...rest] = own
  const written = first.toLocaleUpperCase(code) + rest.join('')
  return written === name ? null : written
}

/** "English, Russian and Ukrainian". */
export const named = (languages: readonly VoiceLanguage[]): string =>
  new Intl.ListFormat('en', { type: 'conjunction' }).format(languages.map(({ name }) => name))

export const megabytes = (bytes: number): string => `${Math.max(1, Math.round(bytes / 1e6))} MB`

/** How much of a pack is here: all of its size, or what came of it so far. */
export const brought = ({ size, state }: Pick<VoicePack, 'size' | 'state'>): string =>
  state.at === 'coming'
    ? `${Math.round(state.got / 1e6)} of ${megabytes(state.size)}`
    : megabytes(size)
