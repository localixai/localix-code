//! Inline suggestions follow the caret and discard file results from older searches.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Icon } from './primitives'

function token(input) {
  const before = input.value.slice(0, input.selectionStart)
  const match = before.match(/(^|\s)([/@])([^\s]*)$/)
  if (!match || (match[2] === '/' && before.length !== match[0].length - match[1].length)) return null
  const [, , kind, query] = match
  return { kind, query, start: before.length - query.length - 1 }
}
function commands(query, known) {
  return known.filter((c) => c.name.toLowerCase().includes(query) || c.description?.toLowerCase().includes(query))
    .sort((a, b) => Number(!a.name.toLowerCase().startsWith(query)) - Number(!b.name.toLowerCase().startsWith(query)))
    .slice(0, 50).map((c) => ({ icon: 'slash', name: `/${c.name}`, about: c.description, text: `/${c.name} ` }))
}
function file(f) {
  const cut = f.path.lastIndexOf('/')
  const inside = f.kind === 'dir'
  return { icon: inside ? 'folder' : 'file', name: f.path.slice(cut + 1),
    about: cut > 0 ? f.path.slice(0, cut) : '', text: `@${f.path}${inside ? '/' : ' '}`,
    path: inside ? null : f.path, inside }
}

export function useSuggestions({ input, replace, chat, known, enabled }) {
  const [word, setWord] = useState(null)
  const [found, setFound] = useState(null)
  const [position, setPosition] = useState(0)
  useEffect(() => {
    if (word?.kind !== '@' || !enabled) return
    let active = true
    chat.search(word.query).catch(() => []).then((files) => {
      if (active) setFound({ word, items: files.map(file) })
    })
    return () => { active = false }
  }, [word, enabled, chat])
  const items = !enabled ? null : word?.kind === '/' ? commands(word.query.toLowerCase(), known)
    : found && found.word === word ? found.items : null
  const at = items?.length ? Math.min(position, items.length - 1) : 0
  const refresh = () => {
    const next = enabled ? token(input.current) : null
    if (next?.kind === word?.kind && next?.query === word?.query && next?.start === word?.start) return
    setPosition(0)
    setWord(next)
  }
  const shut = () => { setWord(null); setFound(null) }
  const pick = (i) => {
    const item = items?.[i]
    if (!item || !word) return
    const node = input.current
    const caret = word.start + item.text.length
    replace(node.value.slice(0, word.start) + item.text + node.value.slice(node.selectionStart), caret)
    if (item.path) chat.remember(item.path)
    if (item.inside) {
      setPosition(0)
      setWord({ ...word, query: item.text.slice(1) })
    } else shut()
  }
  function key(e) {
    if (!word || e.isComposing || e.nativeEvent?.isComposing) return false
    if (e.key === 'Escape') { shut(); return true }
    if (!items?.length) return false
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      setPosition((at + items.length + (e.key === 'ArrowDown' ? 1 : -1)) % items.length)
    } else if (e.key === 'Enter' || e.key === 'Tab') pick(at)
    else return false
    return true
  }
  return { refresh, shut, pick, key, items, at, setPosition, word }
}

function Match({ name, query }) {
  let matched = 0
  const lower = query.toLowerCase()
  return <b>{[...name].map((ch, i) =>
    ch.toLowerCase() === lower[matched] ? (++matched, <mark key={i}>{ch}</mark>) : ch)}</b>
}

export function Suggestions({ menu, hasCommands }) {
  const row = useRef(null)
  const { items, at, word } = menu
  useLayoutEffect(() => { row.current?.scrollIntoView({ block: 'nearest' }) }, [at, items?.length])
  const slash = word?.kind === '/'
  return <div className="inline" id="inline" role="listbox" aria-label={slash ? 'Commands' : 'Files'} hidden={!items}>
    {items && <div className="items">
      {items.map((item, i) => <div className="item" id={`opt${i}`} role="option" key={item.text}
        aria-selected={i === at} data-active={i === at ? '' : undefined} ref={i === at ? row : null}
        onMouseDown={(e) => { e.preventDefault(); menu.pick(i) }} onMouseMove={() => menu.setPosition(i)}>
        <Icon name={item.icon} />
        <span className="caption"><Match name={item.name} query={word.query} />
          {item.about && <span className="about" title={item.about}>{item.about}</span>}</span>
        <kbd aria-hidden="true">↵</kbd>
      </div>)}
      {!items.length && <p className="none">{slash ?
        hasCommands ? 'No command matches' : 'The agent offers no commands yet' : 'No file matches'}</p>}
    </div>}
  </div>
}
