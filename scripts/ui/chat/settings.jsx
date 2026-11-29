//! Session controls group ACP options by category and send native menu requests through the kit.
import React, { useMemo } from 'react'
import { Icon } from './primitives'
import { usePanel } from './panel'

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
const loose = (v) => v?._meta?.['ai.localix/approvals'] === false
const short = (text) => text?.length > 64 ? `${text.slice(0, 64).replace(/\s+\S*$/, '')}…` : text

export function placeOptions(list) {
  const out = { model: null, effort: null, mode: null, tune: [], more: [] }
  const slots = { model: 'model', thought_level: 'effort', mode: 'mode' }
  for (const option of list) {
    if (!Array.isArray(option.options) || typeof option.currentValue !== 'string') continue
    const slot = slots[option.category]
    if (slot && !out[slot]) out[slot] = option
    else (option.category === 'model_config' || slot === 'model' || slot === 'effort' ? out.tune : out.more).push(option)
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

function items(option, choose) {
  return groups(option).flatMap((g) => g.values.map((v) => ({
    label: nameOf(v),
    detail: v.description !== nameOf(v) ? short(v.description) : undefined,
    marked: v.value === option.currentValue && current(option)?.group.id === g.id,
    run: () => { if (v.value !== option.currentValue) choose(option.id, v.value) },
  })))
}
export const submenu = (option, choose) => ({
  label: `${option.name || option.id}: ${current(option)?.value.name || option.currentValue}`,
  items: items(option, choose),
})

function Chip({ kind, label, icon, bare, children, run }) {
  return <button type="button" className={`chip ${kind}`} title={label} aria-label={label}
    aria-haspopup="menu" onClick={(e) => run(e.currentTarget)}>
    {icon && <Icon name={icon} />}{children}{!bare && <Icon name="down" className="chev" />}
  </button>
}

export function ModeControls({ options, native, choose }) {
  const { mode, more } = options
  const active = mode && current(mode)?.value
  const unsafe = loose(active)
  const label = active?.name || mode?.currentValue
  return <div id="pills" role="group" aria-label="Session Settings">
    {mode && <Chip kind={`mode${unsafe ? ' loose' : ''}`} label={`${mode.name}: ${label}`}
      icon={unsafe ? 'shieldOff' : 'shield'} run={(el) => native(el, items(mode, choose))}>
      <span className="label">{label}</span>
    </Chip>}
    {!!more.length && <Chip kind="icon" label="Session Options" icon="sliders" bare
      run={(el) => native(el, more.map((option) => submenu(option, choose)))} />}
  </div>
}

export function ModelControls({ options, icons, agentIcon, native, choose }) {
  const panel = usePanel()
  const { model, effort } = options
  const now = model && current(model)
  const name = now?.value.name || model?.currentValue
  const think = effort && (current(effort)?.value.name || effort.currentValue)
  const label = `Model: ${[now?.group.name, name].filter(Boolean).join(' · ')}${think ? `, reasoning: ${think}` : ''}`
  if (!model && !effort) return null
  return <div id="model">
    {model && <button type="button" className="chip model" title={label} aria-label={label}
      aria-haspopup="dialog" aria-expanded={panel.kind === 'model'}
      onClick={(e) => panel.toggle('model', e.currentTarget)}>
      <Harness svg={icons[now?.group.id] || agentIcon} /><span className="name">{name}</span>
      {think && <span className="reasoning-label">{think}</span>}
      <Icon name="rise" className="chev" />
    </button>}
    {!model && effort && <Chip kind="effort" label={`${effort.name || 'Reasoning'}: ${think}`}
      run={(el) => native(el, items(effort, choose))}><span className="label">{think}</span></Chip>}
  </div>
}
