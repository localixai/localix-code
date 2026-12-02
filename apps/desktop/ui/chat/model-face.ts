//! How the session's options read in the composer's foot row: the mode as its glyph and name,
//! the model as its agent's mark, a short name and the reasoning level dimmed, a quiet tag for
//! each boolean that is on, and every option but the mode and the model as the model picker's
//! settings. Pure.
import type { HarnessSummary } from '@localix-ai/localixd-sdk'
import { nth } from '../shared/nth'
import { isDefault, type Level } from './levels'
import { isLoose, type Option } from './protocol'
import { current, levelsOf, nameOf, type Placed, type Value } from './settings'

/** What the faces read besides the options: the agents' marks, and the agent in use. */
export interface FaceContext {
  readonly icons: Readonly<Record<string, string | undefined>>
  readonly harness?: Pick<HarnessSummary, 'name' | 'icon'> | null
}

/** The mode's face: its name, and whether it asks for no approvals. */
export interface ModeFace {
  readonly option: Option
  readonly name: string
  readonly unsafe: boolean
  readonly title: string
}

/** The model's face: its short name, the reasoning beside it, and its agent's mark. */
export interface ModelFace {
  readonly option: Option | null
  readonly short: string
  readonly think: string | null
  readonly agent: string
  readonly mark: string | undefined
  readonly title: string
}

/** A switch that is on, as its tag reads. */
export interface Tag {
  readonly option: Option
  readonly label: string
}

/** The foot row's faces. */
export interface FootFace {
  readonly mode: ModeFace | null
  readonly model: ModelFace | null
  readonly effort: Option | null
  readonly settings: readonly Option[]
  readonly tags: readonly Tag[]
}

const parentheses = /\s*[([].*?[)\]]\s*/g
// What follows a ` · ` or ` - ` in a name: a provider, a note.
const tail = /\s+[·|–—-]\s+.*$/

/** A name in fewer words, for a tag: without parentheses and notes, its first word. */
export function compactValue(name: string): string {
  return name.replace(parentheses, ' ').replace(tail, '').trim().split(/\s+/).filter(Boolean)[0] ?? name
}

/**
 * A model's name as short as it reads beside its agent's mark: a `Provider/` prefix goes, and
 * so does a first word that repeats the agent's (`Claude Sonnet 5.5` under Claude Code →
 * `Sonnet 5.5`) unless only a version would be left, and a closing remark in parentheses.
 */
export function shortModelName(name: string, agent = ''): string {
  const whole = name.trim().replace(/^[^/\s](?:[^/]*[^/\s])?\/(?=\S)/, '')
  const rest = whole.replace(/\s+\([^()]*\)$/u, '') || whole
  const lead = agent.trim().split(/\s+/)[0]?.toLowerCase() ?? ''
  const [first = '', ...after] = rest.split(/\s+/)
  const others = after.join(' ')
  return lead && first.toLowerCase() === lead && /^\p{L}/u.test(others) ? others : rest
}

function modeFace(mode: Option): ModeFace {
  const value: Value | undefined = current(mode)?.value
  const name = value ? nameOf(value) : String(mode.currentValue)
  return { option: mode, name, unsafe: isLoose(value), title: `${mode.name || 'Mode'}: ${name}` }
}

function modelFace(model: Option | null, effort: Option | null, { icons, harness }: FaceContext): ModelFace {
  const now = model && current(model)
  const agent = now?.group.name || harness?.name || ''
  const level: Level | null = effort && (current(effort)?.value ?? { value: effort.currentValue })
  const think = level && !isDefault(level) ? nameOf(level) : null
  // A model is a select, whose value is a string.
  const name = now ? nameOf(now.value) : String(model?.currentValue)
  const short = model ? shortModelName(name, agent) : level ? nameOf(level) : 'Options'
  return {
    option: model, short, think: model ? think : null, agent,
    mark: (now ? icons[now.group.id] : undefined) || harness?.icon,
    title: [agent, model ? name : null, think].filter(Boolean).join(' · ') || 'Model Settings',
  }
}

/** Tags read short (`Fast mode` → `Fast`), unless two would then read the same. */
function tagsOf(settings: readonly Option[]): Tag[] {
  const on = settings.filter((option) => option.currentValue === true)
  const short = on.map((option) => compactValue(option.name || option.id))
  return on.map((option, index) => ({
    option,
    label: short.filter((other) => other === nth(short, index)).length > 1 ? option.name : nth(short, index),
  }))
}

/**
 * The foot row's faces from `placeOptions`' slots: `mode`, `model` (also when there is no model
 * but there are settings to reach), `tags`, and `settings` (reasoning first, then the rest in
 * the agent's order).
 */
export function footFace(options: Placed<Option>, context: FaceContext): FootFace {
  const effort = levelsOf(options.effort).length > 0 ? options.effort : null
  const settings = [effort, ...options.tune, ...options.more].filter((option): option is Option => Boolean(option))
  return {
    mode: options.mode ? modeFace(options.mode) : null,
    model: options.model || settings.length ? modelFace(options.model, effort, context) : null,
    effort,
    settings,
    tags: tagsOf(settings),
  }
}
