//! Session options grouped by category: the slots the composer's foot shows (mode, model,
//! reasoning), the rest as the model picker's settings, and the agent's mark drawn safely.
import React, { useMemo } from 'react'
import { Icon } from './primitives'

export function groups(option) {
  const grouped = option.options.filter((v) => Array.isArray(v.options))
  return grouped.length ? grouped.map((g) => ({ id: g.group || g.groupId || '', name: g.name, values: g.options }))
    : [{ id: '', values: option.options }]
}
export function current(option) {
  for (const group of groups(option)) {
    const value = group.values.find((v) => v.value === option.currentValue)
    if (value) return { group, value }
  }
  return null
}
export function activeAgent(model) {
  return model ? current(model)?.group.id || '' : ''
}
export const nameOf = (v) => v.name || v.value
/** A mode that asks for no approvals: full access, which the chip marks in the warning colour. */
export const isLoose = (v) => v?._meta?.['ai.localix/approvals'] === false
const short = (text) => text?.length > 64 ? `${text.slice(0, 64).replace(/\s+\S*$/, '')}…` : text
/** A switch the agent offers (`type: "boolean"`), as against a select of values. */
export const isSwitch = (option) => typeof option.currentValue === 'boolean'

export function placeOptions(list) {
  const out = { model: null, effort: null, mode: null, tune: [], more: [] }
  const slots = { model: 'model', thought_level: 'effort', mode: 'mode' }
  for (const option of list) {
    const select = Array.isArray(option.options) && typeof option.currentValue === 'string'
    if (!select && !isSwitch(option)) continue
    const slot = select ? slots[option.category] : undefined
    if (slot && !out[slot]) out[slot] = option
    else (option.category === 'model_config' || slots[option.category] === 'model' ||
      slots[option.category] === 'effort' ? out.tune : out.more).push(option)
  }
  return out
}

const shapes = new Set(['svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon'])
const attributes = {
  viewBox: 'viewBox', d: 'd', fill: 'fill', stroke: 'stroke', 'stroke-width': 'strokeWidth',
  'stroke-linecap': 'strokeLinecap', 'stroke-linejoin': 'strokeLinejoin', 'fill-rule': 'fillRule',
  'clip-rule': 'clipRule', transform: 'transform', opacity: 'opacity', x: 'x', y: 'y', cx: 'cx',
  cy: 'cy', r: 'r', rx: 'rx', ry: 'ry', points: 'points', x1: 'x1', y1: 'y1', x2: 'x2', y2: 'y2',
}
function drawing(node, key) {
  if (!shapes.has(node.localName)) return null
  const props = { key }
  for (const { name, value } of node.attributes) {
    if (Object.hasOwn(attributes, name) && !/url\s*\(/i.test(value)) props[attributes[name]] = value
  }
  if (node.localName === 'svg') props['aria-hidden'] = true
  return React.createElement(node.localName, props, [...node.children].map(drawing))
}
export function Harness({ svg }) {
  const mark = useMemo(() => {
    if (typeof svg !== 'string') return null
    const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
    return root.localName === 'svg' ? drawing(root, 0) : null
  }, [svg])
  return <span className="harness">{mark || <Icon name="tool" />}</span>
}

/** A select's values as the window's menu entries, each with its one-line description. */
export function items(option, choose) {
  return groups(option).flatMap((g) => g.values.map((v) => ({
    label: nameOf(v),
    detail: v.description !== nameOf(v) ? short(v.description) : undefined,
    marked: v.value === option.currentValue && current(option)?.group.id === g.id,
    run: () => { if (v.value !== option.currentValue) choose(option.id, v.value) },
  })))
}

/** The levels an option offers, or none: a model that reports no levels has no reasoning control. */
export const levelsOf = (option) => option && !isSwitch(option) ? groups(option).flatMap((group) => group.values) : []
