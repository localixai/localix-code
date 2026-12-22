/**
 * The model select as the model picker reads it: one tab per harness group (its name, its mark,
 * whether it can run), every value as an entry with its provider: the one the harness says
 * (`ai.localix/provider`), else split off its name (`Google/Gemini 3.8 Flash`); and the short name
 * the trigger shows. The daemon groups a model select by harness, the
 * group's id being the harness's; a select with one unnamed group is the session's own harness.
 * Pure.
 */
import type { HarnessRef, HarnessView, OptionView } from '@localix-code/contracts'
import { harnessRuns } from '@localix-code/contracts'

import { stateSaid } from '../../home/harness-state.ts'

export interface HarnessTab {
  readonly id: string
  readonly name: string
  /** The daemon's standalone SVG mark, or null for the generic glyph. */
  readonly icon: string | null
  readonly available: boolean
  /** Why it cannot run, for the tooltip of a greyed tab and its rows; null when it can. */
  readonly hint: string | null
}

export interface ModelEntry {
  readonly value: string
  /** The value's name without its provider prefix. */
  readonly name: string
  /** The name the trigger shows: without the harness's or provider's leading word. */
  readonly short: string
  readonly description: string | null
  readonly provider: string | null
  readonly tab: HarnessTab
}

export interface Catalog {
  readonly tabs: readonly HarnessTab[]
  readonly entries: readonly ModelEntry[]
  readonly current: ModelEntry | null
}

/** `Google/Gemini 3.8 Flash` → provider `Google`, name `Gemini 3.8 Flash`; a plain name has none. */
export function splitProvider(name: string): {
  readonly provider: string | null
  readonly rest: string
} {
  // The slash is tight on both sides (`OpenCode Zen/Big Pickle`); ` / ` is part of a name.
  const match = /^([^/\s](?:[^/]*[^/\s])?)\/(\S.*)$/.exec(name.trim())
  if (!match?.[1] || !match[2]) return { provider: null, rest: name.trim() }
  return { provider: match[1], rest: match[2] }
}

/**
 * The model's name as short as it reads well beside its harness's mark: the provider prefix goes,
 * and so does a first word that repeats the harness's (`Claude Sonnet 5.5` under Claude Code →
 * `Sonnet 5.5`), unless only a version would be left (`Gemini 3.1 Pro` stays). A trailing remark
 * in parentheses goes too (`Default (recommended)` → `Default`); the picker's row keeps it.
 */
export function shortModelName(name: string, harnessName: string): string {
  const { rest: whole } = splitProvider(name)
  const rest = whole.replace(/\s+\([^()]*\)$/u, '') || whole
  const lead = harnessName.trim().split(/\s+/)[0]?.toLowerCase() ?? ''
  const words = rest.split(/\s+/)
  const first = words[0]?.toLowerCase() ?? ''
  const after = words.slice(1).join(' ')
  if (lead !== '' && first === lead && /^\p{L}/u.test(after)) return after
  return rest
}

/** The longest line taken for a model's name; a sentence about it is longer. */
const NAME_MOST = 24

/**
 * What the composer's chip says for a choice that only stands for a model (`Default`): the model
 * it is now, where the agent's line under it is that model's name (`Opus 5.6`).
 */
export function standsFor(short: string, description: string | null): string {
  const line = description?.trim() ?? ''
  const names = /^default$/i.test(short) && /\d/.test(line) && line.length <= NAME_MOST
  return names ? line : short
}

function tabOf(
  group: { readonly id: string | null; readonly name: string | null },
  harnesses: readonly HarnessView[],
  own: HarnessRef | null,
): HarnessTab {
  const id = group.id ?? own?.id ?? 'models'
  const harness = harnesses.find((each) => each.id === id)
  const name = harness?.name ?? group.name ?? own?.name ?? 'Models'
  const available = harness ? harnessRuns(harness) : true
  return {
    id,
    name,
    icon: harness?.icon ?? null,
    available,
    hint: available ? null : `${name} is ${stateSaid(harness?.state ?? 'unavailable')}`,
  }
}

/** The picker's tabs and entries for a model select (none when there is no model option). */
export function catalogOf(
  model: OptionView | null,
  harnesses: readonly HarnessView[],
  own: HarnessRef | null,
): Catalog {
  if (!model || !('choices' in model)) return { tabs: [], entries: [], current: null }
  const tabs: HarnessTab[] = []
  const entries: ModelEntry[] = []
  for (const group of model.choices.groups) {
    const tab = tabOf(group, harnesses, own)
    if (!tabs.some((each) => each.id === tab.id)) tabs.push(tab)
    for (const choice of group.values) {
      // The harness says its provider (`ai.localix/provider`); an older one only names it.
      const split = splitProvider(choice.name)
      const provider = choice.provider?.name ?? split.provider
      const name = choice.provider?.model ?? split.rest
      entries.push({
        value: choice.value,
        name,
        short: standsFor(shortModelName(name, tab.name), choice.description),
        description: choice.description,
        provider,
        tab,
      })
    }
  }
  const current = entries.find((entry) => entry.value === model.value) ?? null
  return { tabs, entries, current }
}

/**
 * The option that reads as the model's effort: one of category `thought_level`, or a select whose
 * id says effort (`effort`, `reasoning_effort`).
 */
export function effortOption(options: readonly OptionView[]): OptionView | null {
  const ids = /^(?:effort|reasoning[_-]?effort|thought[_-]?level)$/i
  return (
    options.find((option) => option.category === 'thought_level') ??
    options.find((option) => 'choices' in option && ids.test(option.id)) ??
    null
  )
}

/** A select's current value by its name; null for a boolean or an unknown value. */
export function valueName(option: OptionView): string | null {
  if (!('choices' in option)) return null
  for (const group of option.choices.groups) {
    const found = group.values.find((value) => value.value === option.value)
    if (found) return found.name.trim() || found.value
  }
  return option.value.trim() || null
}
