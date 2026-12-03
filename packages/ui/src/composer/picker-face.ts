/**
 * How the session's options read in the composer's toolbar: the mode as a chip with its glyph and
 * name, the model as its harness's mark, its short name and the effort dimmed, a text tag for each
 * boolean that is on, and every other option as the model picker's settings. Pure.
 */
import type { HarnessRef, HarnessView, OptionView } from '@localix-code/contracts'

import { placeOptions } from '../lib/session-facts.ts'
import type { Catalog, HarnessTab, ModelEntry } from './model/model-catalog.ts'
import { catalogOf, effortOption, valueName } from './model/model-catalog.ts'
import type { ModeLook } from './mode-look.ts'
import { modeLook } from './mode-look.ts'
import { compactValue } from './toolbar-fit.ts'

export interface ModeFace {
  readonly option: OptionView
  readonly name: string
  readonly look: ModeLook
  readonly title: string
}

export interface ModelFace {
  readonly option: OptionView
  readonly catalog: Catalog
  readonly entry: ModelEntry | null
  readonly short: string
  /** The effort's value by its name, dimmed after the model; null when there is no effort. */
  readonly effort: string | null
  readonly tab: HarnessTab | null
  /** `harness · model · effort`, for the tooltip and the accessible name. */
  readonly title: string
}

/** A boolean that is on, shown as a quiet text tag beside the pickers while there is room. */
interface OptionTag {
  readonly option: OptionView
  readonly label: string
}

export interface ToolbarPlan {
  readonly mode: ModeFace | null
  readonly model: ModelFace | null
  /** The options the model picker sets above its list: effort, toggles, other selects. */
  readonly settings: readonly OptionView[]
  readonly tags: readonly OptionTag[]
}

/** What the plan needs besides the options: the harnesses' names, states and marks. */
export interface PlanContext {
  readonly harnesses: readonly HarnessView[]
  readonly own: HarnessRef | null
}

function modeFace(option: OptionView): ModeFace {
  const name = valueName(option) ?? option.name
  const value = typeof option.value === 'string' ? option.value : ''
  return { option, name, look: modeLook(value, name), title: `${option.name}: ${name}` }
}

/** An effort left at the harness's own default says nothing beside the model. */
const isDefault = (option: OptionView): boolean =>
  typeof option.value === 'string' && option.value.trim().toLowerCase() === 'default'

function modelFace(option: OptionView, effort: OptionView | null, context: PlanContext): ModelFace {
  const catalog = catalogOf(option, context.harnesses, context.own)
  const entry = catalog.current
  const tab = entry?.tab ?? catalog.tabs[0] ?? null
  const short = entry?.short ?? valueName(option) ?? option.name
  const effortName = effort && !isDefault(effort) ? valueName(effort) : null
  const title = [tab?.name, entry?.name ?? short, effortName].filter(Boolean).join(' · ')
  return { option, catalog, entry, short, effort: effortName, tab, title }
}

/** Tags read short (`Fast mode` → `Fast`), unless two would read the same. */
function tagsOf(options: readonly OptionView[]): OptionTag[] {
  const on = options.filter((option) => option.value === true)
  const short = on.map((option) => compactValue(option.name))
  return on.map((option, index) => {
    const label = short[index] ?? option.name
    const clash = short.filter((other) => other === label).length > 1
    return { option, label: clash ? option.name : label }
  })
}

export function toolbarPlan(options: readonly OptionView[], context: PlanContext): ToolbarPlan {
  const placed = placeOptions(options)
  const effort = effortOption(placed.rest)
  return {
    mode: placed.mode ? modeFace(placed.mode) : null,
    model: placed.model ? modelFace(placed.model, effort, context) : null,
    settings: placed.rest,
    tags: tagsOf(placed.rest),
  }
}
