//! Board snapshots, column vocabulary, and native action descriptions.
import { nth } from '../shared/nth'

/** A column of the board, as the app names it (`src/board/model.rs`, `Column`). */
export type Column = 'backlog' | 'todo' | 'doing' | 'review' | 'done' | 'discarded'

/** One thing that happened to a card: who did it, when, and where it went or what they wrote. */
export interface Step {
  /** Seconds since the epoch. */
  at: number
  /** `person`, `agent` (the main agent) or a worker's name. */
  by: string
  to?: Column
  text?: string
}

/** A card as the app sends it (`src/board/model.rs`, `Card`); fields it leaves out are absent. */
export interface Card {
  id: string
  title: string
  note?: string
  column: Column
  who?: string
  blocked?: string
  result?: string
  tab?: string
  session?: number
  history: Step[]
}

/** A coding agent installed that a card can be run by. */
interface Agent {
  id: string
  name: string
}

/** The work session the board is shown inside, and the name the side shows it by. */
export interface Session {
  id: number
  name: string
}

/** What the app sends to paint the board (`src/board/page.rs`, `frame`). */
export interface Frame {
  key: string
  project: string
  limit: number
  now: number
  cards: Card[]
  agents: Agent[]
  session?: Session | null
}

/** What the board holds: the last frame painted, when it was, and a refusal shown to the person. */
export interface BoardState extends Frame {
  session: Session | null
  notice: { text: string } | null
  paintedAt?: number
}

/** What the board asks the app to do (`k` and its JSON on the native channel), as
 *  `src/board/person.rs` takes it. */
export type Action =
  | { op: 'add'; title: string; to: Column }
  | { op: 'edit'; card: string; title: string }
  | { op: 'edit'; card: string; note: string }
  | { op: 'move'; card: string; to: Column; before?: string | null | undefined }
  | { op: 'run'; card: string; agent: string }
  | { op: 'accept' | 'unblock' | 'remove'; card: string }
  | { op: 'return' | 'comment'; card: string; text: string }
  | { op: 'limit'; limit: number }
  /** The card the board shows (null: none), for the project's chats to offer; nothing changes. */
  | { op: 'open'; card: string | null }

export const titles: Record<Column, string> = {
  backlog: 'Backlog', todo: 'Todo', doing: 'Doing', review: 'Review', done: 'Done', discarded: 'Discarded',
}
const order: readonly Column[] = ['backlog', 'todo', 'doing', 'review', 'done', 'discarded']
export const columns: readonly (readonly [Column, string])[] = order.map((column) => [column, titles[column]])
export const empty: Record<Column, string> = {
  backlog: 'Ideas wait here until moved to Todo', todo: 'Cards ready for an agent',
  doing: 'Cards an agent is working on', review: 'Work waiting for you to accept',
  done: 'Cards you accepted', discarded: 'Cards given up',
}
export const waiting = (card: Card): boolean => card.column === 'backlog' || card.column === 'todo'
export const lastMove = (card: Card): Step | undefined => card.history.findLast((step) => step.to)
export const since = (card: Card): number => lastMove(card)?.at || 0
export const closed = (card: Card): boolean => card.column === 'done' || card.column === 'discarded'
export const folded = (key: Column, count: number): boolean =>
  count === 0 && ['backlog', 'review', 'done', 'discarded'].includes(key)
// A board shown inside a work session lists that session's cards while its filter is on.
export const ofSession = (cards: Card[], session: Session | null): Card[] =>
  session ? cards.filter((card) => card.session === session.id) : cards

/** The board's store: the frames the app sends, held back while the person drags or composes. */
export interface BoardModel {
  subscribe(listener: () => void): () => void
  snapshot(): BoardState
  frame(next: Frame): void
  hold(reason: string): void
  release(reason: string): void
  refuse(text: string): void
  dismiss(): void
}

export function createBoard(): BoardModel {
  let state: BoardState = { key: '', project: '', limit: 1, now: 0, cards: [], agents: [], session: null, notice: null }
  let signature: string | undefined
  let queued: Frame | null = null
  const held = new Set<string>()
  const listeners = new Set<() => void>()
  const patch = (data: Partial<BoardState>) => {
    state = { ...state, ...data }
    listeners.forEach((listener) => listener())
  }
  function paint(next: Frame) {
    const key = JSON.stringify([next.key, next.project, next.limit, next.cards, next.agents, next.session])
    if (key === signature && next.now === state.now) return
    signature = key
    patch({ ...next, session: next.session ?? null, paintedAt: Date.now() })
  }
  return {
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener) } },
    snapshot: () => state,
    frame(next) { if (held.size) queued = next; else paint(next) },
    hold(reason) { held.add(reason) },
    release(reason) {
      held.delete(reason)
      if (!held.size && queued) { const next = queued; queued = null; paint(next) }
    },
    refuse(text) { patch({ notice: { text } }) },
    dismiss() { patch({ notice: null }) },
  }
}

const colors: readonly string[] = ['#0a84ff', '#bf5af2', '#ff9f0a', '#30b0c7', '#ff375f', '#5e5ce6', '#34c759', '#a2845e']
export function hue(name: string): string {
  if (name === 'agent' || name === 'person') return 'var(--gray)'
  let hash = 7
  for (const char of name) hash = (hash * 33 + char.charCodeAt(0)) >>> 0
  return nth(colors, hash % colors.length)
}

export function age(now: number, then: number): string {
  const seconds = Math.max(0, now - then)
  if (seconds < 60) return 'now'
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`
  return `${Math.floor(seconds / 86400)}d`
}

/** The glyphs a board button may show (`ui.tsx`). */
export type IconName = 'close' | 'check' | 'back' | 'fold' | 'open' | 'plus' | 'trash' | 'chevron' | 'play' | 'filter'

/** A card's one quick action: its label, its glyph, and what it asks the app (none: a menu of agents). */
export type Quick = [label: string, icon: IconName, asks: Action | null]

export function quick(card: Card): Quick | null {
  if (card.column === 'done') return ['Reopen', 'back', { op: 'move', card: card.id, to: 'todo' }]
  if (card.column === 'backlog') return ['Move to Todo', 'open', { op: 'move', card: card.id, to: 'todo' }]
  if (card.blocked) return ['Unblock', 'check', { op: 'unblock', card: card.id }]
  if (card.column === 'todo') return ['Run with an agent…', 'play', null]
  return null
}
