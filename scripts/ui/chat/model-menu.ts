//! The model's menu, the window's own (`menuAbove`), kept short: the agents, each a submenu of
//! its models, the one in use checked (an agent localixd lists by itself alone is one item that
//! moves the chat there); then the reasoning, a submenu of its levels; then the switches, checked
//! when on, and every other choice as a submenu ("Agent: Default"). Once the chat has begun, the
//! other agents' models are for a new chat, and off. A long list of models from several
//! providers (`Google/…`) is a submenu a provider. A pick applies at once, and while it is on its
//! way the menu checks it already; one that moves the chat to another agent is said at the top
//! ("Switching to Codex…"), everything off until the move ends. The system draws it,
//! so it is the window's glass, keys and type-to-select; this file only says what is in it. Pure.
import type { HarnessSummary } from '@localix-ai/localixd-sdk'
import { nth } from '../shared/nth'
import { inRankOrder } from './levels'
import type { Leaf, MenuItem } from './menu-item'
import { current, groups, isSwitch, levelsOf, nameOf, type Group, type Setting, type Value } from './settings'

/** A value a pick sets: a select's value, or a switch's. */
type Picked = string | boolean

/** A pick on its way: the setting and the value it is being set to. */
export interface Pending {
  readonly configId: string
  readonly value: Picked
}

/** What the model's menu is made from. */
export interface Given {
  /** The model option, or none when the agent offers only settings. */
  readonly model: Setting | null
  /** The reasoning first, then the agent's other settings. */
  readonly settings: readonly Setting[]
  /** The reasoning option among `settings`. */
  readonly effort: Setting | null
  /** The agents localixd knows. */
  readonly harnesses: readonly Pick<HarnessSummary, 'id' | 'state'>[]
  /** The chat may move to another agent (nothing sent yet). */
  readonly canSwitch: boolean
  /** A change is on its way: nothing can be picked. */
  readonly configuring: boolean
  readonly choose: (id: string, value: Picked) => unknown
  readonly pending?: Pending | null
}

/** How the menu's items pick: off while a change is on its way, else setting a value. */
interface Picks {
  readonly configuring: boolean
  readonly set: (option: Setting, value: Picked) => () => void
}

/** An agent the daemon lists by itself alone: its models come once the chat moves to it. */
const unlisted = ({ id, values }: Group) => !!id && values.length === 1 && values[0]?.value === id
const agentName = ({ id, name }: Group) => name || id
/** An agent the daemon says cannot run now. */
const down = (harnesses: Given['harnesses'], id: string) => {
  const agent = harnesses.find((each) => each.id === id)
  return !!agent?.state && agent.state !== 'ready'
}
/** More models than this, from more than one provider, are split by provider. */
const long = 12
const provider = /^([^/\s][^/]*)\/(\S.*)$/

/** The entries of the model's menu. */
export function modelMenu({ model, settings, effort, harnesses, canSwitch, configuring, choose, pending }: Given): MenuItem[] {
  const to = model && pending ? movingTo([model], pending.configId, pending.value) : null
  model = model && withPending(model, pending)
  // The reasoning is one of the settings: it stays that same option, as `rest` tells it apart.
  const reasoning = effort && withPending(effort, pending)
  settings = settings.map((option) => option === effort && reasoning ? reasoning : withPending(option, pending))
  effort = reasoning
  const set = (option: Setting, value: Picked) => () => {
    if (!configuring && option.currentValue !== value) choose(option.id, value)
  }
  const pick: Picks = { configuring, set }
  const main = model ? agents(model, harnesses, canSwitch, pick) : []
  const levels: MenuItem[] = []
  if (effort) {
    levels.push({ label: `${effort.name || 'Reasoning'}: ${chosenName(effort)}`,
      items: inRankOrder(levelsOf(effort)).map((level) => valueItem(effort, level, pick)) })
  }
  const sections: MenuItem[][] = [main, levels]
  const rest = settings.filter((option) => option !== effort)
  if (rest.length) {
    sections.push(rest.map((option): MenuItem => isSwitch(option)
      ? { label: option.name || option.id, marked: option.currentValue === true, off: configuring,
        run: set(option, option.currentValue !== true) }
      : { label: `${option.name || option.id}: ${chosenName(option)}`,
        items: levelsOf(option).map((value) => valueItem(option, value, pick)) }))
  }
  const entries = sections.filter((section) => section.length)
    .flatMap((section, index): MenuItem[] => index ? [{ line: true }, ...section] : section)
  return to ? [{ head: `Switching to ${to}…` }, ...entries] : entries
}

/** `option` as it will be once the pick on its way (`pending`) is made. */
const withPending = (option: Setting, pending: Pending | null | undefined): Setting =>
  pending?.configId === option.id ? { ...option, currentValue: pending.value } : option

/** The agent a pick of `value` for `configId` moves the chat to, by name; none for a pick within
 *  the agent in use, or of anything but the model. */
export function movingTo(options: readonly Setting[], configId: string, value: Picked): string | null {
  const model = options.find((option) => option.id === configId && option.category === 'model')
  if (!model) return null
  const now = current(model)?.group.id
  const group = groups(model).find((each) => each.id && each.values.some((v) => v.value === value))
  return group && group.id !== now ? agentName(group) : null
}

/** The agents, each a submenu of its models, the one in use checked; or, where the option has no
 *  agents, one submenu of the models under "Model: <the one in use>". */
function agents(model: Setting, harnesses: Given['harnesses'], canSwitch: boolean, { configuring, set }: Picks): MenuItem[] {
  const now = current(model)
  const all = groups(model)
  const only = all.length === 1 ? nth(all, 0) : null
  if (only && !only.id) {
    return [{ label: `Model: ${now ? nameOf(now.value) : String(model.currentValue)}`,
      items: byProvider(only.values.map((value) => valueItem(model, value, { configuring, set }, only))) }]
  }
  return all.map((group): MenuItem => {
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
function valueItem(option: Setting, value: Value, { configuring, set }: Picks, group?: Group): Leaf {
  const on = value.value === option.currentValue && (!group || current(option)?.group.id === group.id)
  return { label: nameOf(value), marked: on, off: configuring, run: set(option, value.value) }
}

/** A long list of `Provider/Name` items as a submenu a provider, each item named without it;
 *  a short or single-provider list as it is. */
export function byProvider(items: readonly Leaf[]): MenuItem[] {
  const split = items.map((item) => item.label.match(provider))
  const names = new Set(split.map((match) => match?.[1] ?? ''))
  if (items.length <= long || names.size < 2) return [...items]
  const order: string[] = []
  const by = new Map<string, Leaf[]>()
  items.forEach((item, index) => {
    const match = split[index]
    const name = match?.[1] ?? 'Other'
    let under = by.get(name)
    if (!under) { under = []; by.set(name, under); order.push(name) }
    under.push(match ? { ...item, label: nth(match, 2) } : item)
  })
  return order.map((name) => ({ label: name, items: by.get(name) ?? [] }))
}

const chosenName = (option: Setting) => {
  const now = current(option)?.value
  return now ? nameOf(now) : String(option.currentValue)
}
