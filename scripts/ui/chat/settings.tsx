//! Session options grouped by category: the slots the composer's foot shows (mode, model,
//! reasoning), the rest as the model picker's settings, and the agent's mark drawn safely.
import React, { useMemo, type ReactElement } from 'react'
import type { SessionConfigSelectOption } from '@localix-ai/localixd-sdk'
import type { Level } from './levels'
import { Icon } from './primitives'

/** A setting as these helpers read it: an option of the agent's (`protocol.ts`'s `Option`), its
 *  values in `options` when it is a select. */
export interface Setting {
  readonly id: string
  readonly name?: string | null
  readonly category?: string | null
  readonly currentValue?: unknown
  readonly options?: unknown
}

/** A value of a setting, as an agent offers it. */
export type Value = SessionConfigSelectOption

/** The values of a select under one agent (`id`, empty for none), as `groups` reads them. */
export interface Group {
  readonly id: string
  readonly name?: string
  readonly values: readonly Value[]
}

/** The value a select has now, and the group it is in. */
export interface Current {
  readonly group: Group
  readonly value: Value
}

/** What an entry of a select's `options` may hold, each field checked before it is read: a
 *  value, or a group of values. */
interface Told {
  readonly value?: unknown
  readonly options?: unknown
  readonly group?: unknown
  readonly groupId?: unknown
  readonly name?: unknown
}
const toldOf = (value: unknown): Told => (typeof value === 'object' && value !== null ? value : {})
const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : [])
// The values come decoded by the SDK: an entry with a value of its own is one as it sent it.
const isValue = (value: unknown): value is Value => typeof toldOf(value).value === 'string'
const valuesOf = (list: unknown): Value[] => listOf(list).filter(isValue)

export function groups(option: Setting): Group[] {
  const grouped = listOf(option.options).map(toldOf).filter((v) => Array.isArray(v.options))
  return grouped.length ? grouped.map((g): Group => ({
    id: String(g.group || g.groupId || ''),
    ...(typeof g.name === 'string' ? { name: g.name } : {}),
    values: valuesOf(g.options),
  })) : [{ id: '', values: valuesOf(option.options) }]
}
export function current(option: Setting): Current | null {
  for (const group of groups(option)) {
    const value = group.values.find((v) => v.value === option.currentValue)
    if (value) return { group, value }
  }
  return null
}
export function activeAgent(model: Setting | null): string {
  return model ? current(model)?.group.id || '' : ''
}
/** A value's or a level's name, else the value itself. */
export const nameOf = (v: Level): string => {
  const name = v.name || v.value
  return typeof name === 'string' ? name : String(name ?? '')
}
const short = (text: string | null | undefined) =>
  text && text.length > 64 ? `${text.slice(0, 64).replace(/\s+\S*$/, '')}…` : text
/** A switch the agent offers (`type: "boolean"`), as against a select of values. */
export const isSwitch = (option: Setting): boolean => typeof option.currentValue === 'boolean'

/** The options in their places in the foot: the mode, the model, the reasoning, and the rest,
 *  the model's tuning first. */
export interface Placed<O extends Setting> {
  readonly mode: O | null
  readonly model: O | null
  readonly effort: O | null
  readonly tune: readonly O[]
  readonly more: readonly O[]
}

type Slot = 'model' | 'effort' | 'mode'
const slots: Readonly<Record<string, Slot | undefined>> = { model: 'model', thought_level: 'effort', mode: 'mode' }

export function placeOptions<O extends Setting>(list: readonly O[]): Placed<O> {
  const out: Record<Slot, O | null> = { model: null, effort: null, mode: null }
  const tune: O[] = []
  const more: O[] = []
  for (const option of list) {
    const select = Array.isArray(option.options) && typeof option.currentValue === 'string'
    if (!select && !isSwitch(option)) continue
    const slot = select ? slots[option.category ?? ''] : undefined
    if (slot && !out[slot]) out[slot] = option
    else (option.category === 'model_config' || slots[option.category ?? ''] === 'model' ||
      slots[option.category ?? ''] === 'effort' ? tune : more).push(option)
  }
  return { model: out.model, effort: out.effort, mode: out.mode, tune, more }
}

const shapes = new Set(['svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon'])
const attributes: Readonly<Record<string, string>> = {
  viewBox: 'viewBox', d: 'd', fill: 'fill', stroke: 'stroke', 'stroke-width': 'strokeWidth',
  'stroke-linecap': 'strokeLinecap', 'stroke-linejoin': 'strokeLinejoin', 'fill-rule': 'fillRule',
  'clip-rule': 'clipRule', transform: 'transform', opacity: 'opacity', x: 'x', y: 'y', cx: 'cx',
  cy: 'cy', r: 'r', rx: 'rx', ry: 'ry', points: 'points', x1: 'x1', y1: 'y1', x2: 'x2', y2: 'y2',
}
function drawing(node: Element, key: number): ReactElement | null {
  if (!shapes.has(node.localName)) return null
  const props: Record<string, string | number | boolean> = { key }
  for (const { name, value } of node.attributes) {
    const prop = Object.hasOwn(attributes, name) ? attributes[name] : undefined
    if (prop && !/url\s*\(/i.test(value)) props[prop] = value
  }
  if (node.localName === 'svg') props['aria-hidden'] = true
  return React.createElement(node.localName, props, [...node.children].map(drawing))
}
export function Harness({ svg }: { svg: string | null | undefined }) {
  const mark = useMemo(() => {
    if (typeof svg !== 'string') return null
    const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
    return root.localName === 'svg' ? drawing(root, 0) : null
  }, [svg])
  return <span className="harness">{mark || <Icon name="tool" />}</span>
}

/** An entry of the window's menu for one value of a select, with its one-line description. */
export interface ValueEntry {
  readonly label: string
  readonly detail: string | undefined
  readonly marked: boolean
  readonly run: () => void
}

/** A select's values as the window's menu entries, each with its one-line description. */
export function items(option: Setting, choose: (id: string, value: string) => unknown): ValueEntry[] {
  return groups(option).flatMap((g) => g.values.map((v) => ({
    label: nameOf(v),
    detail: v.description !== nameOf(v) ? short(v.description) ?? undefined : undefined,
    marked: v.value === option.currentValue && current(option)?.group.id === g.id,
    run: () => { if (v.value !== option.currentValue) choose(option.id, v.value) },
  })))
}

/** The levels an option offers, or none: a model that reports no levels has no reasoning control. */
export const levelsOf = (option: Setting | null): Value[] =>
  option && !isSwitch(option) ? groups(option).flatMap((group) => group.values) : []
