//! How the session's options read in the composer's foot row: the mode as its glyph and name,
//! the model as its agent's mark, a short name and the reasoning level dimmed, a quiet tag for
//! each boolean that is on, and every option but the mode and the model as the model picker's
//! settings. Pure.
import { isLoose } from './protocol'
import { current, levelsOf, nameOf } from './settings'
import { isDefault } from './levels'

const parentheses = /\s*[([].*?[)\]]\s*/g
// What follows a ` · ` or ` - ` in a name: a provider, a note.
const tail = /\s+[·|–—-]\s+.*$/

/** A name in fewer words, for a tag: without parentheses and notes, its first word. */
export function compactValue(name) {
  return name.replace(parentheses, ' ').replace(tail, '').trim().split(/\s+/).filter(Boolean)[0] ?? name
}

/**
 * A model's name as short as it reads beside its agent's mark: a `Provider/` prefix goes, and
 * so does a first word that repeats the agent's (`Claude Sonnet 5.5` under Claude Code →
 * `Sonnet 5.5`) unless only a version would be left, and a closing remark in parentheses.
 */
export function shortModelName(name, agent = '') {
  const whole = name.trim().replace(/^[^/\s](?:[^/]*[^/\s])?\/(?=\S)/, '')
  const rest = whole.replace(/\s+\([^()]*\)$/u, '') || whole
  const lead = agent.trim().split(/\s+/)[0]?.toLowerCase() ?? ''
  const [first = '', ...after] = rest.split(/\s+/)
  const others = after.join(' ')
  return lead && first.toLowerCase() === lead && /^\p{L}/u.test(others) ? others : rest
}

function modeFace(mode) {
  const value = current(mode)?.value
  const name = value ? nameOf(value) : mode.currentValue
  return { option: mode, name, unsafe: isLoose(value), title: `${mode.name || 'Mode'}: ${name}` }
}

function modelFace(model, effort, { icons, harness }) {
  const now = model && current(model)
  const agent = now?.group.name || harness?.name || ''
  const level = effort && (current(effort)?.value ?? { value: effort.currentValue })
  const think = level && !isDefault(level) ? nameOf(level) : null
  const name = now ? nameOf(now.value) : model?.currentValue
  const short = model ? shortModelName(name, agent) : level ? nameOf(level) : 'Options'
  return {
    option: model, short, think: model ? think : null, agent,
    mark: icons[now?.group.id] || harness?.icon,
    title: [agent, model ? name : null, think].filter(Boolean).join(' · ') || 'Model Settings',
  }
}

/** Tags read short (`Fast mode` → `Fast`), unless two would then read the same. */
function tagsOf(settings) {
  const on = settings.filter((option) => option.currentValue === true)
  const short = on.map((option) => compactValue(option.name || option.id))
  return on.map((option, index) => ({
    option,
    label: short.filter((other) => other === short[index]).length > 1 ? option.name : short[index],
  }))
}

/**
 * The foot row's faces from `placeOptions`' slots: `mode`, `model` (also when there is no model
 * but there are settings to reach), `tags`, and `settings` (reasoning first, then the rest in
 * the agent's order).
 */
export function footFace(options, context) {
  const effort = levelsOf(options.effort).length ? options.effort : null
  const settings = [effort, ...options.tune, ...options.more].filter(Boolean)
  return {
    mode: options.mode ? modeFace(options.mode) : null,
    model: options.model || settings.length ? modelFace(options.model, effort, context) : null,
    effort,
    settings,
    tags: tagsOf(settings),
  }
}
