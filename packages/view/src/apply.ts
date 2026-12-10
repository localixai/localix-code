/**
 * The view state's reducer: one op applied to a state gives the next state, never mutating the
 * old one. The core keeps its copy of the state by it and every page keeps its own by it, so the
 * two agree by construction (S11). Each op is handled by its entry in a registry typed over the
 * op union (LS-TYPE-3): a new op does not compile until it has one.
 */
import type {
  Item,
  ItemId,
  SessionId,
  SessionRow,
  SessionView,
  ToolBody,
  ViewOp,
  ViewState,
} from '@localix-code/contracts'
import { shownId, STREAMING_KINDS } from '@localix-code/contracts'

import { EMPTY_STATE } from './empty.ts'
import { applyFrame } from './terminal.ts'

type Handlers = {
  readonly [K in ViewOp['op']]: (state: ViewState, op: Extract<ViewOp, { op: K }>) => ViewState
}

const newestFirst = (a: SessionRow, b: SessionRow): number => b.updatedAt - a.updatedAt

function withSession(
  state: ViewState,
  id: SessionId,
  change: (session: SessionView) => SessionView,
): ViewState {
  const session = state.open[id]
  if (!session) return state
  return { ...state, open: { ...state.open, [id]: change(session) } }
}

function withoutKey<V>(record: Readonly<Record<SessionId, V>>, id: SessionId) {
  const { [id]: _gone, ...rest } = record
  return rest as Readonly<Record<SessionId, V>>
}

function putItem(items: readonly Item[], item: Item): readonly Item[] {
  const at = items.findIndex((existing) => existing.id === item.id)
  if (at === -1) return [...items, item]
  return items.with(at, item)
}

const STREAMING: readonly string[] = STREAMING_KINDS

function appendTerminal(body: readonly ToolBody[], terminal: string, text: string) {
  return body.map((entry) =>
    'terminal' in entry && entry.terminal === terminal
      ? { ...entry, output: entry.output + text }
      : entry,
  )
}

/** The item with `text` appended, or the same item when it does not stream. */
function appended(item: Item, text: string, terminal: string | null): Item {
  if (terminal !== null) {
    return 'body' in item ? { ...item, body: appendTerminal(item.body, terminal, text) } : item
  }
  if (STREAMING.includes(item.kind) && 'markdown' in item) {
    return { ...item, markdown: item.markdown + text }
  }
  return item
}

function appendTo(items: readonly Item[], id: ItemId, text: string, terminal: string | null) {
  const at = items.findIndex((item) => item.id === id)
  const item = items[at]
  if (!item) return items
  const next = appended(item, text, terminal)
  return next === item ? items : items.with(at, next)
}

const HANDLERS: Handlers = {
  snapshot: (_state, op) => op.state,
  connection: (state, op) => ({ ...state, connection: op.connection }),
  draft: (state, op) => ({ ...state, draft: op.draft }),
  sessions: (state, op) => ({
    ...state,
    sessions: op.rows.toSorted(newestFirst),
    listing: op.listing,
  }),
  row: (state, op) => ({
    ...state,
    sessions: [...state.sessions.filter((row) => row.id !== op.row.id), op.row].toSorted(
      newestFirst,
    ),
  }),
  'row.remove': (state, op) => ({
    ...state,
    sessions: state.sessions.filter((row) => row.id !== op.id),
  }),
  'session.open': (state, op) => ({
    ...state,
    open: { ...state.open, [op.session.id]: op.session },
  }),
  'session.close': (state, op) => ({ ...state, open: withoutKey(state.open, op.id) }),
  'session.meta': (state, op) =>
    withSession(state, op.id, (session) => ({ ...session, ...op.meta })),
  'item.put': (state, op) =>
    withSession(state, op.session, (session) => ({
      ...session,
      items: putItem(session.items, op.item),
    })),
  'item.append': (state, op) =>
    withSession(state, op.session, (session) => {
      const items = appendTo(session.items, op.id, op.text, op.terminal)
      return items === session.items ? session : { ...session, items }
    }),
  'items.prepend': (state, op) =>
    withSession(state, op.session, (session) => {
      const have = new Set(session.items.map((item) => item.id))
      const older = op.items.filter((item) => !have.has(item.id))
      return { ...session, items: [...older, ...session.items] }
    }),
  limits: (state, op) => ({ ...state, limits: op.limits }),
  agents: (state, op) => ({ ...state, agents: op.agents }),
  'signin.terminal': (state, op) => ({
    ...state,
    agents: { ...state.agents, terminal: op.terminal },
  }),
  'terminal.frame': (state, op) => {
    const shown = state.terminals.shown
    if (shown && shownId(shown) === op.frame.terminal) {
      const { total, offset, len } = op.frame.scroll
      const screen = applyFrame(shown.screen, op.frame)
      const back = Math.max(0, total - offset - len)
      const terminal = { ...shown, screen, back, history: total, mouse: op.frame.mouse }
      return { ...state, terminals: { ...state.terminals, shown: terminal } }
    }
    const signIn = state.agents.terminal
    const on = signIn && 'terminal' in signIn.state ? signIn.state.terminal : null
    if (!signIn || on !== op.frame.terminal) return state
    const screen = applyFrame(signIn.screen, op.frame)
    return { ...state, agents: { ...state.agents, terminal: { ...signIn, screen } } }
  },
  'terminals.list': (state, op) => ({
    ...state,
    terminals: { ...state.terminals, list: op.list },
  }),
  'terminal.shown': (state, op) => ({
    ...state,
    terminals: { ...state.terminals, shown: op.shown },
  }),
  workspace: (state, op) => ({ ...state, workspace: op.workspace }),
  host: (state, op) => ({ ...state, host: op.host }),
  settings: (state, op) => ({ ...state, settings: op.settings }),
  flags: (state, op) => ({ ...state, flags: op.flags }),
  favourites: (state, op) => ({ ...state, favourites: op.favourites }),
  projects: (state, op) => ({ ...state, projects: op.projects }),
  machine: (state, op) => ({ ...state, machine: op.machine }),
  log: (state, op) => ({ ...state, log: op.log }),
  account: (state, op) => ({ ...state, account: op.account }),
}

/** The state after `op`. */
export function apply(state: ViewState, op: ViewOp): ViewState {
  const handle = HANDLERS[op.op] as (state: ViewState, op: ViewOp) => ViewState
  return handle(state, op)
}

/** The state after every op in order. */
export function applyAll(state: ViewState, ops: readonly ViewOp[]): ViewState {
  return ops.reduce(apply, state)
}

export { EMPTY_STATE }
