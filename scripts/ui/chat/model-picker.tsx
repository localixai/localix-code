//! Search all advertised models and keep local shortcuts without changing the conversation.
import React, { useLayoutEffect, useRef, useState } from 'react'
import { Icon } from './primitives'
import { current, groups, Harness, nameOf, submenu } from './settings'

type Value = { value: string; name?: string; description?: string }
type Group = { id: string; name?: string; values: Value[] }
type Entry = { group: Group; value: Value }
type Option = { id: string; name?: string; currentValue: string; options: (Value | {
  group?: string; groupId?: string; name?: string; options: Value[]
})[] }
type Pick = (id: string, value: string) => Promise<boolean | undefined>
type Memory = { pinned: string[]; recent: string[] }
type Props = {
  options: { model: Option; effort?: Option | null; tune: Option[] }
  icons: Record<string, string | undefined>
  choose: Pick
  native: (element: HTMLElement, items: ReturnType<typeof submenu>[]) => void
  close: (focus: boolean) => void
  bridge: { across: (el: HTMLElement, selected: string) => void; inView: (el: HTMLElement, item: Element) => void }
  canProbe: boolean
  configuring: boolean
}

const keyOf = ({ group, value }: Entry) => JSON.stringify([group.id, value.value])
const storageKey = 'llxterm.chat.models.v1'
let remembered: Memory = { pinned: [], recent: [] }
function readMemory(): Memory {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
    if (saved && Array.isArray(saved.pinned) && Array.isArray(saved.recent)) {
      const ids = (values: unknown[], limit: number) => values.filter((id): id is string => typeof id === 'string').slice(0, limit)
      remembered = { pinned: ids(saved.pinned, 64), recent: ids(saved.recent, 8) }
    }
  } catch { /* Without persistent storage, remember for this WebView's lifetime. */ }
  return remembered
}
function saveMemory(next: Memory) {
  remembered = next
  try { localStorage.setItem(storageKey, JSON.stringify(next)) } catch { /* In-memory fallback. */ }
}
const unlisted = ({ id, values }: Group) => !!id && values.length === 1 && values[0]?.value === id
const groupName = ({ id, name }: Group) => name || id

function ModelRow({ entry, on, disabled, pinned, select, pin, showAgent }: {
  entry: Entry; on: boolean; disabled: boolean; pinned: boolean
  select: (entry: Entry) => void; pin: (entry: Entry) => void; showAgent: boolean
}) {
  const { group, value } = entry
  const label = nameOf(value)
  const detail = [showAgent && groupName(group), value.description !== label && value.description].filter(Boolean).join(' · ')
  const pinLabel = `${pinned ? 'Unpin' : 'Pin'} ${label}`
  return <div className="model-row tw:flex tw:items-center tw:min-w-0 tw:gap-0.5">
    <button type="button" className="row model-choice tw:grow tw:min-w-0" aria-pressed={on}
      disabled={disabled} title={detail || undefined} onClick={() => select(entry)}>
      <span className="text"><b>{label}</b>{detail && <small>{detail}</small>}</span>
      {on && <Icon name="check" />}
    </button>
    <button type="button" className="btn plain ico model-pin" aria-pressed={pinned}
      title={pinLabel} aria-label={pinLabel} onClick={() => pin(entry)}><Icon name="star" /></button>
  </div>
}

export function ModelPicker({ options, icons, native, choose, close, bridge, canProbe, configuring }: Props) {
  const { model, effort, tune } = options
  const agents: Group[] = groups(model)
  const now = current(model)
  const [selected, setSelected] = useState(now?.group.id ?? agents[0]?.id)
  const [loading, setLoading] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [reasoning, setReasoning] = useState(false)
  const [memory, setMemory] = useState(readMemory)
  const index = Math.max(0, agents.findIndex((group) => group.id === selected))
  const group = agents[index] ?? { id: '', values: [] }
  const optionsByAgent = agents.flatMap((group) => unlisted(group) ? [] : group.values.map((value) => ({ group, value })))
  const byId = new Map(optionsByAgent.map((entry) => [keyOf(entry), entry]))
  const tabs = useRef<HTMLDivElement>(null), list = useRef<HTMLDivElement>(null)
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const searching = terms.length > 0
  const models = optionsByAgent.filter((entry) => {
    if (!searching) return entry.group.id === group.id
    const { group: owner, value } = entry
    const words = [groupName(owner), nameOf(value), value.value, value.description].filter(Boolean).join(' ').toLowerCase()
    return terms.every((term) => words.includes(term))
  })
  const active = (entry: Entry) => now?.group.id === entry.group.id && model.currentValue === entry.value.value
  const allowed = (entry: Entry) => !configuring && loading === null && (entry.group.id === now?.group.id || canProbe)
  const present = (ids: string[]) => ids.map((key) => byId.get(key)).filter((entry): entry is Entry => !!entry)
  const pins = searching ? [] : present(memory.pinned)
  const recent = searching ? [] : present(memory.recent.filter((key) => !memory.pinned.includes(key))).slice(0, 3)

  useLayoutEffect(() => { if (tabs.current) bridge.across(tabs.current, '[aria-selected="true"]') }, [bridge])
  useLayoutEffect(() => { if (list.current) list.current.scrollTop = 0 }, [group.id, query])

  function switchAgent() {
    if (!canProbe || !unlisted(group) || model.currentValue === group.id || configuring || loading !== null) return
    setLoading(group.id)
    void choose(model.id, group.id).finally(() => setLoading(null))
  }
  function pin(entry: Entry) {
    const key = keyOf(entry), latest = readMemory()
    const pinned = latest.pinned.includes(key) ? latest.pinned.filter((id) => id !== key) : [key, ...latest.pinned].slice(0, 64)
    const next = { ...latest, pinned }
    saveMemory(next)
    setMemory(next)
  }
  function pick(entry: Entry) {
    if (!allowed(entry)) return
    close(true)
    if (!active(entry)) void choose(model.id, entry.value.value).then((changed) => {
      if (!changed) return
      const key = keyOf(entry), latest = readMemory()
      saveMemory({ ...latest, recent: [key, ...latest.recent.filter((id) => id !== key)].slice(0, 8) })
    })
  }
  function browse(agent: Group, event: HTMLElement) {
    setSelected(agent.id)
    setQuery('')
    if (tabs.current) bridge.inView(tabs.current, event)
  }
  function handleArrow(e: React.KeyboardEvent<HTMLDivElement>) {
    if (!['Home', 'End', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? agents.length - 1 :
      (index + agents.length + (e.key === 'ArrowRight' ? 1 : -1)) % agents.length
    const tab = tabs.current?.children[next]
    const agent = agents[next]
    if (!(tab instanceof HTMLElement) || !agent) return
    e.preventDefault()
    browse(agent, tab)
    tab.focus()
  }
  const rows = (entries: Entry[], showAgent: boolean) => entries.map((entry) => <ModelRow key={keyOf(entry)} entry={entry}
    on={active(entry)} disabled={!allowed(entry)} pinned={memory.pinned.includes(keyOf(entry))}
    select={pick} pin={pin} showAgent={showAgent} />)
  const shortcuts = new Set([...pins, ...recent].map(keyOf))
  const available = models.filter((entry) => !shortcuts.has(keyOf(entry)))

  return <>
    <label className="search"><Icon name="search" />
      <input type="search" aria-label="Search models" placeholder="Search all models" value={query}
        data-clear-on-escape aria-controls="model-values" onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape' && query) {
            e.preventDefault()
            setQuery('')
          } else if (e.key === 'Enter') {
            const choices = models.filter(allowed)
            if (choices.length === 1 && choices[0]) { e.preventDefault(); pick(choices[0]) }
          }
        }} />
    </label>
    <div className="agents" role="tablist" aria-label="Agents" ref={tabs} onKeyDown={handleArrow}>
      {agents.map((agent, i) => <button key={agent.id || i} id={`model-agent-${i}`} type="button" role="tab"
        aria-controls="model-values" aria-selected={index === i} tabIndex={index === i ? 0 : -1}
        className="agent" onClick={(e) => browse(agent, e.currentTarget)}>
        <Harness svg={icons[agent.id]} /><span>{groupName(agent) || 'Models'}</span>
      </button>)}
    </div>
    <div className="list" id="model-values" role={searching ? 'region' : 'tabpanel'}
      aria-label={searching ? 'Model search results' : undefined}
      aria-labelledby={searching ? undefined : `model-agent-${index}`} ref={list} aria-busy={loading !== null}>
      {pins.length > 0 && <><div className="group">Pinned</div>{rows(pins, true)}</>}
      {recent.length > 0 && <><div className="group">Recent</div>{rows(recent, true)}</>}
      {loading === group.id && <p className="none" role="status">Loading models…</p>}
      {!searching && loading !== group.id && unlisted(group) &&
        (canProbe && model.currentValue !== group.id ?
          <button className="row" type="button" disabled={configuring || loading !== null} onClick={switchAgent}>
            <span className="text"><b>Switch to {groupName(group)}</b><small>Changes the agent for this conversation</small></span>
          </button> : <p className="none">No models available</p>)}
      {!searching && shortcuts.size > 0 && available.length > 0 && <div className="group">{groupName(group) || 'Models'}</div>}
      {rows(available, searching)}
      {searching && !models.length && <p className="none" role="status">No matching models</p>}
      {!searching && !unlisted(group) && !models.length && !shortcuts.size && <p className="none">No models available</p>}
    </div>
    {(effort || tune.length > 0) && <div className="model-settings">
      {effort && <>
        <button type="button" className="row reasoning-toggle" aria-expanded={reasoning}
          aria-controls="reasoning-values" onClick={() => setReasoning(!reasoning)}>
          <span className="tw:grow">Reasoning</span>
          <span className="side">{current(effort)?.value.name || effort.currentValue}</span><Icon name="down" />
        </button>
        <div id="reasoning-values" hidden={!reasoning} role="group" aria-label="Reasoning levels">
          {groups(effort).flatMap((group: Group) => group.values.map((value, index) =>
            <button key={`${group.id}/${value.value}`} type="button" className="row reasoning-choice"
              disabled={configuring} aria-pressed={effort.currentValue === value.value}
              onClick={() => { if (effort.currentValue !== value.value) void choose(effort.id, value.value) }}>
              <span aria-hidden="true" className="reasoning-bars">{group.values.map((_, at) =>
                <i key={at} data-filled={at <= index ? '' : undefined} />)}</span>
              <span className="tw:grow">{nameOf(value)}</span>
              {effort.currentValue === value.value && <Icon name="check" />}
            </button>))}
        </div>
      </>}
      {!!tune.length && <button className="btn plain" type="button" aria-haspopup="menu"
        onClick={(e) => native(e.currentTarget, tune.map((option) => submenu(option, choose)))}>Model Settings</button>}
    </div>}
  </>
}
