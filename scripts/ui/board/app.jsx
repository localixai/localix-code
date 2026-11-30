//! The board composes the lanes, inspector and ready-to-use native menu commands.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Style } from '../shared/style'
import { Inspector } from './inspector'
import { Lane } from './lanes'
import { action, closed, columns, folded, ofSession, waiting } from './model'
import { Placement, useDrag } from './placement'
import { BoardButton, Icon } from './ui'
import boardStyle from './style'

// Inside a work session the board lists that session's cards; the filter is on each time the
// board comes into a session and puts every card back while it is off.
function SessionFilter({ session, on, toggle }) {
  const words = on ? `Cards of ${session.name} only. Show all cards` : `All cards. Show ${session.name} only`
  return <BoardButton icon="filter" label="This Session Only" title={words} aria-pressed={on} onClick={toggle} />
}

function BoardBar({ state, send, add, filter }) {
  const [draft, setDraft] = useState('')
  const work = state.cards.filter((card) => card.column !== 'backlog' && card.column !== 'discarded')
  const done = work.filter((card) => card.column === 'done').length
  function key(e) {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Escape') { setDraft(''); return }
    if (e.key !== 'Enter' || !draft.trim()) return
    e.preventDefault()
    send({ op: 'add', title: draft.trim(), to: 'backlog' })
    setDraft('')
  }
  return <div className="bar tw:flex tw:shrink-0 tw:items-center">
    <svg className="ring" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <circle className="track" cx="9" cy="9" r="7" />
      <circle className="fill" id="ring" cx="9" cy="9" r="7" strokeDasharray="43.98"
        strokeDashoffset={43.98 * (1 - (work.length ? done / work.length : 0))} transform="rotate(-90 9 9)" />
    </svg>
    <h1 id="h">{state.project ? `Board · ${state.project}` : 'Board'}</h1>
    <span className="count" id="sub">{work.length ? `${done} of ${work.length} done` : 'No cards yet'}</span>
    {state.session && <SessionFilter session={state.session} on={filter.on} toggle={filter.toggle} />}
    <label className="new"><Icon name="plus" />
      <input id="add" ref={add} aria-label="New card in Backlog" placeholder="New card in Backlog"
        value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={key} />
      <kbd>N</kbd>
    </label>
  </div>
}

function Notice({ notice, dismiss }) {
  const timer = useRef(0)
  const stop = () => clearTimeout(timer.current)
  const later = () => { stop(); timer.current = setTimeout(dismiss, 4000) }
  useEffect(() => {
    if (notice) later()
    return stop
  }, [notice])
  return <div id="toast" role="alert" className={notice ? 'on' : ''}
    onMouseEnter={stop} onMouseLeave={later} onClick={dismiss}>{notice?.text}</div>
}

function boardMenus({ state, bridge, act, fold, move, open, arm }) {
  const agents = (card) => state.agents.length ? state.agents.map((agent) => ({
    label: agent.name,
    run() { fold('doing', false); act(action('run', card, { agent: agent.id })) },
  })) : [{ label: 'No Agents Installed', off: true }]
  const moves = (card) => columns.map(([column, label]) => ({
    label, marked: column === card.column, off: column === card.column,
    run: () => move(card.id, column),
  }))
  return {
    run: (card, anchor) => bridge.under(anchor, agents(card)),
    moveMenu: (card, anchor) => bridge.under(anchor, moves(card)),
    menu: (card, x, y) => bridge.menu(x, y, [
      { label: 'Open', run: () => open(card.id) },
      card.column === 'review' && { label: 'Accept', run: () => act(action('accept', card)) },
      card.column === 'review' && { label: 'Send Back…', run: () => open(card.id, true) },
      card.blocked && { label: 'Unblock', run: () => act(action('unblock', card)) },
      waiting(card) && { label: 'Run With', items: agents(card) },
      { line: true },
      { label: 'Move To', items: moves(card) },
      !closed(card) && { label: 'Discard', run: () => move(card.id, 'discarded') },
      { line: true },
      { label: 'Delete…', run: () => { open(card.id); arm(card.id) } },
    ]),
  }
}

function useClock(state) {
  const [delta, setDelta] = useState(0)
  useEffect(() => {
    if (!state.paintedAt) return
    setDelta(0)
    const timer = setInterval(() => setDelta(Math.floor((Date.now() - state.paintedAt) / 1000)), 30000)
    return () => clearInterval(timer)
  }, [state.paintedAt])
  return state.now + delta
}

function useInspector(state, add, root) {
  const [opened, setOpened] = useState(null)
  const [returning, setReturning] = useState(false)
  const [removing, setRemoving] = useState(null)
  const timer = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  const card = state.cards.find((item) => item.id === opened)
  function open(id, sendBack = false) {
    if (id !== opened) setRemoving(null)
    setOpened(id)
    setReturning(sendBack)
  }
  function close() {
    const list = root.current?.querySelectorAll('.card[data-id]') || []
    const target = [...list].find((item) => item.dataset.id === opened)
    setOpened(null)
    setReturning(false)
    setRemoving(null)
    target?.focus({ preventScroll: true })
  }
  function arm(id) {
    clearTimeout(timer.current)
    setRemoving(id)
    timer.current = setTimeout(() => setRemoving(null), 4000)
  }
  useLayoutEffect(() => {
    if (opened && !card) { setOpened(null); setReturning(false); setRemoving(null) }
  }, [card, opened])
  useEffect(() => {
    const keyboard = (e) => {
      if (e.isComposing) return
      const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '')
      if (e.key === 'Escape') {
        if (typing) document.activeElement.blur()
        if (opened) close()
      } else if ((e.code === 'KeyN' || e.key.toLowerCase() === 'n') && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        add.current.focus()
      }
    }
    window.addEventListener('keydown', keyboard)
    return () => window.removeEventListener('keydown', keyboard)
  }, [opened])
  return { card, returning, removing: removing === opened && !!opened, open, close, arm,
    finishReturn: () => setReturning(false) }
}

function useSessionFilter(state) {
  const id = state.session?.id ?? null
  const [off, setOff] = useState(null)
  // Coming into a session (or into another) puts the filter back on, before it is painted.
  useLayoutEffect(() => setOff(null), [id])
  const on = id !== null && off !== id
  const cards = useMemo(() => on ? ofSession(state.cards, state.session) : state.cards, [state.cards, on, id])
  return { on, cards, toggle: () => setOff(on ? id : null) }
}

export function Board({ model, bridge }) {
  const board = useSyncExternalStore(model.subscribe, model.snapshot)
  const filter = useSessionFilter(board)
  const state = useMemo(() => ({ ...board, cards: filter.cards }), [board, filter.cards])
  const [folds, setFolds] = useState({})
  const root = useRef(null)
  const add = useRef(null)
  const drag = useDrag(model)
  const now = useClock(state)
  const inspector = useInspector(state, add, root)
  const act = bridge.act
  const fold = (key, folded) => setFolds((previous) => ({ ...previous, [key]: folded }))
  const move = (card, to, before) => { fold(to, false); act({ op: 'move', card, to, before }) }
  const controls = { act, fold, move, ...inspector }
  Object.assign(controls, boardMenus({ state, bridge, ...controls }))
  return <div className={inspector.card ? 'board-view inspecting' : 'board-view'} ref={root}
    onCompositionStart={() => model.hold('composition')} onCompositionEnd={() => model.release('composition')}>
    <Style>{boardStyle}</Style>
    <BoardBar state={state} send={act} add={add} filter={filter} />
    <Placement dragging={!!drag.id} revision={state.cards}>
      {columns.map(([column, title]) => {
        const cards = state.cards.filter((card) => card.column === column)
        return <Lane key={column} column={column} title={title} cards={cards}
          folded={folds[column] ?? folded(column, cards.length)} selected={inspector.card?.id}
          limit={state.limit} controls={controls} drag={drag} now={now} />
      })}
    </Placement>
    <Inspector card={inspector.card} returning={inspector.returning} removing={inspector.removing}
      now={now} controls={controls} />
    <Notice notice={state.notice} dismiss={model.dismiss} />
  </div>
}
