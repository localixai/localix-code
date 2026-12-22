/**
 * How the session's options read in the composer's row: the model as its harness's mark, its short
 * name and its effort, and the mode, named in the same chip where it lets the agent act unasked
 * (`model/model-chip.tsx`), or the glyph of the control that stands in the chip's place for an
 * agent with no model (`agent-options.tsx`). Pure.
 */
import type { HarnessRef, HarnessView, OptionView } from '@localix-code/contracts'

import { placeOptions } from '../lib/session-facts.ts'
import type { Catalog, HarnessTab, ModelEntry } from './model/model-catalog.ts'
import { catalogOf, effortOption, valueName } from './model/model-catalog.ts'
import type { ModeLook } from './mode-look.ts'
import { modeLook } from './mode-look.ts'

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

export interface ToolbarPlan {
  readonly mode: ModeFace | null
  readonly model: ModelFace | null
  /** The agent's other options, for its options menu: effort, toggles, other selects. */
  readonly settings: readonly OptionView[]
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

export function toolbarPlan(options: readonly OptionView[], context: PlanContext): ToolbarPlan {
  const placed = placeOptions(options)
  const effort = effortOption(placed.rest)
  return {
    mode: placed.mode ? modeFace(placed.mode) : null,
    model: placed.model ? modelFace(placed.model, effort, context) : null,
    settings: placed.rest,
  }
}
