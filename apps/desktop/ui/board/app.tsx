//! The board composes the lanes, inspector and ready-to-use native menu commands.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type RefObject } from 'react'
import { Style } from '../shared/style'
import type { Controls } from './controls'
import { Inspector } from './inspector'
import { Lane } from './lanes'
import {
  type Action, type BoardModel, type BoardState, type Card, type Column, type Session,
  closed, columns, folded, ofSession, waiting,
} from './model'
import { Placement, useDrag } from './placement'
import { BoardButton, Icon } from './ui'
import boardStyle from './style.css' with { type: 'text' }

/** What the board asks of the window: an action, a menu under a control, a menu where a card was asked. */
export interface Bridge {
  act(action: Action): void
  under(anchor: Element, entries: KitEntry[]): void
  menu(x: number, y: number, entries: KitEntry[]): void
}

/** The session filter: whether it is on, the cards it lets through, and the button's toggle. */
interface Filter {
  on: boolean
  cards: Card[]
  toggle(): void
}

// Inside a work session the board lists that session's cards; the filter is on each time the
// board comes into a session and puts every card back while it is off.
function SessionFilter({ session, on, toggle }: { session: Session; on: boolean; toggle: () => void }) {
  const words = on ? `Cards of ${session.name} only. Show all cards` : `All cards. Show ${session.name} only`
  return <BoardButton icon="filter" label="This Session Only" title={words} aria-pressed={on} onClick={toggle} />
}

function BoardBar({ state, send, add, filter }:
  { state: BoardState; send: (action: Action) => void; add: RefObject<HTMLInputElement | null>; filter: Filter }) {
  const [draft, setDraft] = useState('')
  const work = state.cards.filter((card) => card.column !== 'backlog' && card.column !== 'discarded')
  const done = work.filter((card) => card.column === 'done').length
  function key(e: KeyboardEvent<HTMLInputElement>) {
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

function Notice({ notice, dismiss }: { notice: BoardState['notice']; dismiss: () => void }) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const stop = () => clearTimeout(timer.current)
  const later = () => { stop(); timer.current = setTimeout(dismiss, 4000) }
  useEffect(() => {
    if (notice) later()
    return stop
  }, [notice])
  return <div id="toast" role="alert" className={notice ? 'on' : ''}
    onMouseEnter={stop} onMouseLeave={later} onClick={dismiss}>{notice?.text}</div>
}

type Menus = Pick<Controls, 'run' | 'moveMenu' | 'menu'>
type Base = Omit<Controls, keyof Menus>

function boardMenus({ state, bridge, act, fold, move, open, arm }:
  { state: BoardState; bridge: Bridge } & Base): Menus {
  // Each agent's program in a terminal, then a chat of the person's on its default agent.
  const runs = (card: Card, agent: string) => () => { fold('doing', false); act({ op: 'run', card: card.id, agent }) }
  const agents = (card: Card): KitEntry[] => [
    ...(state.agents.length
      ? state.agents.map((agent) => ({ label: agent.name, run: runs(card, agent.id) }))
      : [{ label: 'No Agents Installed', off: true }]),
    { line: true },
    { label: 'In a Chat', run: runs(card, 'chat') },
  ]
  const moves = (card: Card): KitEntry[] => columns.map(([column, label]) => ({
    label, marked: column === card.column, off: column === card.column,
    run: () => move(card.id, column),
  }))
  return {
    run: (card, anchor) => bridge.under(anchor, agents(card)),
    moveMenu: (card, anchor) => bridge.under(anchor, moves(card)),
    menu: (card, x, y) => bridge.menu(x, y, [
      { label: 'Open', run: () => open(card.id) },
      card.column === 'review' && { label: 'Accept', run: () => act({ op: 'accept', card: card.id }) },
      card.column === 'review' && { label: 'Send Back…', run: () => open(card.id, true) },
      !!card.blocked && { label: 'Unblock', run: () => act({ op: 'unblock', card: card.id }) },
      waiting(card) && { label: 'Run With', items: agents(card) },
      { line: true },
      { label: 'Move To', items: moves(card) },
      !closed(card) && { label: 'Discard', run: () => move(card.id, 'discarded') },
      { line: true },
      { label: 'Delete…', run: () => { open(card.id); arm(card.id) } },
    ]),
  }
}

function useClock(state: BoardState): number {
  const [delta, setDelta] = useState(0)
  useEffect(() => {
    const painted = state.paintedAt
    if (!painted) return
    setDelta(0)
    const timer = setInterval(() => setDelta(Math.floor((Date.now() - painted) / 1000)), 30000)
    return () => clearInterval(timer)
  }, [state.paintedAt])
  return state.now + delta
}

interface Inspecting {
  card: Card | undefined
  returning: boolean
  removing: boolean
  open(id: string, sendBack?: boolean): void
  close(): void
  arm(id: string): void
  finishReturn(): void
}

function useInspector(state: BoardState, add: RefObject<HTMLInputElement | null>, root: RefObject<HTMLDivElement | null>): Inspecting {
  const [opened, setOpened] = useState<string | null>(null)
  const [returning, setReturning] = useState(false)
  const [removing, setRemoving] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const card = state.cards.find((item) => item.id === opened)
  function open(id: string, sendBack = false) {
    if (id !== opened) setRemoving(null)
    setOpened(id)
    setReturning(sendBack)
  }
  function close() {
    const list = root.current?.querySelectorAll<HTMLElement>('.card[data-id]') ?? []
    const target = [...list].find((item) => item.dataset.id === opened)
    setOpened(null)
    setReturning(false)
    setRemoving(null)
    target?.focus({ preventScroll: true })
  }
  function arm(id: string) {
    clearTimeout(timer.current)
    setRemoving(id)
    timer.current = setTimeout(() => setRemoving(null), 4000)
  }
  useLayoutEffect(() => {
    if (opened && !card) { setOpened(null); setReturning(false); setRemoving(null) }
  }, [card, opened])
  useEffect(() => {
    const keyboard = (e: globalThis.KeyboardEvent) => {
      if (e.isComposing) return
      const focus = document.activeElement
      const typing = /^(INPUT|TEXTAREA)$/.test(focus?.tagName || '')
      if (e.key === 'Escape') {
        if (typing && focus instanceof HTMLElement) focus.blur()
        if (opened) close()
      } else if ((e.code === 'KeyN' || e.key.toLowerCase() === 'n') && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        add.current?.focus()
      }
    }
    window.addEventListener('keydown', keyboard)
    return () => window.removeEventListener('keydown', keyboard)
  }, [opened])
  return { card, returning, removing: removing === opened && !!opened, open, close, arm,
    finishReturn: () => setReturning(false) }
}

function useSessionFilter(state: BoardState): Filter {
  const id = state.session?.id ?? null
  const [off, setOff] = useState<number | null>(null)
  // Coming into a session (or into another) puts the filter back on, before it is painted.
  useLayoutEffect(() => setOff(null), [id])
  const on = id !== null && off !== id
  const cards = useMemo(() => on ? ofSession(state.cards, state.session) : state.cards, [state.cards, on, id])
  return { on, cards, toggle: () => setOff(on ? id : null) }
}

/** Says which card the board shows as that changes (not at first, when it shows none). */
function useOpenCard(card: string | null, act: (action: Action) => void) {
  const said = useRef<string | null>(null)
  useEffect(() => {
    if (card === said.current) return
    said.current = card
    act({ op: 'open', card })
  }, [card, act])
}

export function Board({ model, bridge }: { model: BoardModel; bridge: Bridge }) {
  const board = useSyncExternalStore(model.subscribe, model.snapshot)
  const filter = useSessionFilter(board)
  const state = useMemo(() => ({ ...board, cards: filter.cards }), [board, filter.cards])
  const [folds, setFolds] = useState<Partial<Record<Column, boolean>>>({})
  const root = useRef<HTMLDivElement>(null)
  const add = useRef<HTMLInputElement>(null)
  const drag = useDrag(model)
  const now = useClock(state)
  const inspector = useInspector(state, add, root)
  const act = bridge.act
  useOpenCard(inspector.card?.id ?? null, act)
  const fold = (key: Column, folded: boolean) => setFolds((previous) => ({ ...previous, [key]: folded }))
  const move = (card: string, to: Column, before?: string | null) => { fold(to, false); act({ op: 'move', card, to, before }) }
  const base: Base = { act, fold, move, ...inspector }
  const controls: Controls = { ...base, ...boardMenus({ state, bridge, ...base }) }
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
