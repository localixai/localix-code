//! The model's menu, the window's own (`menuAbove`), kept short: the agents, each a submenu of
//! its models, the one in use checked (an agent localixd lists by itself alone is one item that
//! moves the chat there); then the reasoning, a submenu of its levels; then the switches, checked
//! when on, and every other choice as a submenu ("Agent: Default"). Once the chat has begun, the
//! other agents' models are for a new chat, and off. A long list of models from several
//! providers (`Google/…`) is a submenu a provider. A pick applies at once, and while it is on its
//! way the menu checks it already; one that moves the chat to another agent is said at the top
//! ("Switching to Codex…"), everything off until the move ends. The system draws it,
//! so it is the window's glass, keys and type-to-select; this file only says what is in it. Pure.
import { current, groups, isSwitch, levelsOf, nameOf } from './settings'
import { inRankOrder } from './levels'

/** An agent the daemon lists by itself alone: its models come once the chat moves to it. */
const unlisted = ({ id, values }) => !!id && values.length === 1 && values[0]?.value === id
const agentName = ({ id, name }) => name || id
/** An agent the daemon says cannot run now. */
const down = (harnesses, id) => {
  const agent = harnesses.find((each) => each.id === id)
  return !!agent?.state && agent.state !== 'ready'
}
/** More models than this, from more than one provider, are split by provider. */
const long = 12
const provider = /^([^/\s][^/]*)\/(\S.*)$/

/**
 * The entries of the model's menu.
 * @param {object} given
 * @param {object | null} given.model the model option, or none when the agent offers only settings
 * @param {object[]} given.settings the reasoning first, then the agent's other settings
 * @param {object | null} given.effort the reasoning option among `settings`
 * @param {{id: string, state?: string}[]} given.harnesses the agents localixd knows
 * @param {boolean} given.canSwitch the chat may move to another agent (nothing sent yet)
 * @param {boolean} given.configuring a change is on its way: nothing can be picked
 * @param {(id: string, value: string | boolean) => unknown} given.choose
 */
export function modelMenu({ model, settings, effort, harnesses, canSwitch, configuring, choose, pending }) {
  const to = model && pending ? movingTo([model], pending.configId, pending.value) : null
  model = model && withPending(model, pending)
  // The reasoning is one of the settings: it stays that same option, as `rest` tells it apart.
  const reasoning = effort && withPending(effort, pending)
  settings = settings.map((option) => option === effort ? reasoning : withPending(option, pending))
  effort = reasoning
  const set = (option, value) => () => {
    if (!configuring && option.currentValue !== value) choose(option.id, value)
  }
  const pick = { configuring, set }
  const main = model ? agents(model, harnesses, canSwitch, pick) : []
  const levels = []
  if (effort) {
    levels.push({ label: `${effort.name || 'Reasoning'}: ${chosenName(effort)}`,
      items: inRankOrder(levelsOf(effort)).map((level) => valueItem(effort, level, pick)) })
  }
  const sections = [main, levels]
  const rest = settings.filter((option) => option !== effort)
  if (rest.length) {
    sections.push(rest.map((option) => isSwitch(option)
      ? { label: option.name || option.id, marked: option.currentValue === true, off: configuring,
        run: set(option, option.currentValue !== true) }
      : { label: `${option.name || option.id}: ${chosenName(option)}`,
        items: levelsOf(option).map((value) => valueItem(option, value, pick)) }))
  }
  const entries = sections.filter((section) => section.length)
    .flatMap((section, index) => index ? [{ line: true }, ...section] : section)
  return to ? [{ head: `Switching to ${to}…` }, ...entries] : entries
}

/** `option` as it will be once the pick on its way (`pending`) is made. */
const withPending = (option, pending) =>
  pending?.configId === option.id ? { ...option, currentValue: pending.value } : option

/** The agent a pick of `value` for `configId` moves the chat to, by name; none for a pick within
 *  the agent in use, or of anything but the model. */
export function movingTo(options, configId, value) {
  const model = options.find((option) => option.id === configId && option.category === 'model')
  if (!model) return null
  const now = current(model)?.group.id
  const group = groups(model).find((each) => each.id && each.values.some((v) => v.value === value))
  return group && group.id !== now ? agentName(group) : null
}

/** The agents, each a submenu of its models, the one in use checked; or, where the option has no
 *  agents, one submenu of the models under "Model: <the one in use>". */
function agents(model, harnesses, canSwitch, { configuring, set }) {
  const now = current(model)
  const all = groups(model)
  if (all.length === 1 && !all[0].id) {
    return [{ label: `Model: ${now ? nameOf(now.value) : String(model.currentValue)}`,
      items: byProvider(all[0].values.map((value) => valueItem(model, value, { configuring, set }, all[0]))) }]
  }
  return all.map((group) => {
    const mine = group.id === now?.group.id
    const off = !mine && (!canSwitch || configuring || down(harnesses, group.id))
    if (unlisted(group) && !mine) return { label: agentName(group), off, run: set(model, group.id) }
    const items = byProvider(group.values.map((value) => ({
      ...valueItem(model, value, { configuring, set }, group), off: off || configuring,
    })))
    return { label: agentName(group), marked: mine,
      items: !mine && !canSwitch ? [{ head: 'In a New Chat' }, ...items] : items }
  })
}

/** A value of `option` as an item, checked when in use (for a model, in use under its agent). */
function valueItem(option, value, { configuring, set }, group) {
  const on = value.value === option.currentValue && (!group || current(option)?.group.id === group.id)
  return { label: nameOf(value), marked: on, off: configuring, run: set(option, value.value) }
}

/** A long list of `Provider/Name` items as a submenu a provider, each item named without it;
 *  a short or single-provider list as it is. */
export function byProvider(items) {
  const split = items.map((item) => item.label.match(provider))
  const names = new Set(split.map((match) => match?.[1] ?? ''))
  if (items.length <= long || names.size < 2) return items
  const order = []
  const by = new Map()
  items.forEach((item, index) => {
    const name = split[index]?.[1] ?? 'Other'
    if (!by.has(name)) { by.set(name, []); order.push(name) }
    by.get(name).push(split[index] ? { ...item, label: split[index][2] } : item)
  })
  return order.map((name) => ({ label: name, items: by.get(name) }))
}

const chosenName = (option) => {
  const now = current(option)?.value
  return now ? nameOf(now) : String(option.currentValue)
}
