/**
 * The client of the daemon, sans I/O (LS-CORE-1): `init` once, then `step` for every event the
 * host sees, each by its entry in a registry typed over the event union. A step's view changes
 * are posted to every page as one `ops` message; `status` and `persist` follow when they changed.
 */
import type { ViewState } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import type { HostEvent, Persisted, Stepped } from './api.ts'
import {
  onConnected,
  onMissing,
  onNewest,
  onUnsupported,
  onRefused,
  onSpawned,
} from './connection.ts'
import { heard, onPrepared, onMoved } from './alive.ts'
import { showUnshown } from './asks.ts'
import { FIRST_CONN } from './conn.ts'
import { arm } from './due.ts'
import { onDue, onExited, onRetry, onToken } from './ended.ts'
import { onWorkspace } from './draft.ts'
import { onFile, onWritten } from './files.ts'
import { onAsked, onError, onNotified, onResult, onWithdrawn } from './incoming.ts'
import { onIntent } from './intents.ts'
import { freshView } from './open.ts'
import { report } from './persist.ts'
import { onHolds, onPresence } from './presence.ts'
import type { CoreState } from './state.ts'
import { newLive } from './state.ts'
import type { Tx } from './tx.ts'
import { begin, effect, emit, flush, setConn } from './tx.ts'
import { NO_TASKS } from './tasks/index.ts'
import { onViewClosed, onViewOpened } from './views.ts'
import { refreshWork } from './work.ts'

export type { CoreState } from './state.ts'

type Events = {
  readonly [K in HostEvent['kind']]: (tx: Tx, event: Extract<HostEvent, { kind: K }>) => void
}

const EVENTS: Events = {
  spawned: (tx) => onSpawned(tx),
  connected: (tx, event) => onConnected(tx, event),
  refused: (tx, event) => onRefused(tx, event.failure),
  result: (tx, event) => onResult(tx, event.call, event.result),
  error: (tx, event) => onError(tx, event.call, event.error),
  asked: (tx, event) => onAsked(tx, event.ask, event.request),
  withdrawn: (tx, event) => onWithdrawn(tx, event.ask),
  notified: (tx, event) => onNotified(tx, event.note),
  exited: (tx, event) => onExited(tx, event),
  missing: (tx, event) => onMissing(tx, event),
  unsupported: (tx, event) => onUnsupported(tx, event),
  newest: (tx, event) => onNewest(tx, event.said),
  due: (tx) => onDue(tx),
  retry: (tx) => onRetry(tx),
  presence: (tx, event) => onPresence(tx, event),
  holds: (tx, event) => onHolds(tx, event.why, event.on),
  far: (tx) => setConn(tx, { far: true }),
  prepared: (tx) => onPrepared(tx),
  moved: (tx, event) => onMoved(tx, event),
  token: (tx) => onToken(tx),
  intent: (tx, event) => onIntent(tx, event.view, event.intent),
  'view.opened': (tx, event) => onViewOpened(tx, event.view, event.route),
  'view.closed': (tx, event) => onViewClosed(tx, event.view, event.returns),
  workspace: (tx, event) => onWorkspace(tx, event.workspace),
  host: (tx, event) => emit(tx, { op: 'host', host: event.host }),
  mcp: (tx, event) => {
    tx.state = { ...tx.state, mcp: event.servers }
  },
  file: (tx, event) => onFile(tx, event.request, event.text),
  written: (tx, event) => onWritten(tx, event.request, event.ok),
}

/** What the daemon itself says, over the connection there is. */
const SAID: { readonly [K in HostEvent['kind']]?: true } = {
  connected: true,
  refused: true,
  result: true,
  error: true,
  asked: true,
  withdrawn: true,
  notified: true,
}

/** Whether `event` is said by a connection that is over: one that ended, or was let go for a new
 *  one, whose chats go on from the cursor they had then. Taken, it would be told twice. */
const late = ({ conn }: CoreState, event: HostEvent): boolean =>
  SAID[event.kind] === true && (!conn.alive || conn.replacing)

function finish(tx: Tx): Stepped<CoreState> {
  arm(tx)
  refreshWork(tx)
  flush(tx)
  report(tx)
  return { state: tx.state, effects: tx.effects }
}

/** The first state: the daemon is started, the sessions that were open come back as opening. */
export function init(persisted: Persisted | null, now: number): Stepped<CoreState> {
  const state: CoreState = {
    view: EMPTY_STATE,
    calls: { next: 0, pending: {} },
    conn: { ...FIRST_CONN, heardAt: now },
    live: {},
    openOrder: [],
    asks: {},
    unshown: {},
    kept: {},
    told: [],
    accessAsks: {},
    routes: persisted?.routes ?? {},
    mcp: [],
    views: [],
    reads: {},
    reviews: {},
    writes: {},
    peeks: {},
    prefs: {},
    prefsHeard: false,
    held: {},
    draft: { fetch: -1, chosen: {}, cwd: null },
    tasks: NO_TASKS,
    seq: 0,
    looking: true,
    termFlow: {},
    voices: {},
    brings: { said: null, of: {} },
    saying: null,
    paneOpens: {},
    panePendingSize: {},
    said: { status: '', persist: '' },
  }
  const tx = begin(state, now)
  for (const open of persisted?.open ?? []) {
    tx.state = {
      ...tx.state,
      live: { ...tx.state.live, [open.id]: newLive(open.cwd) },
      openOrder: [...tx.state.openOrder, open.id],
    }
    emit(tx, {
      op: 'session.open',
      session: freshView(open.id, { title: '', cwd: open.cwd, harness: null }, 'opening'),
    })
  }
  effect(tx, { kind: 'spawn' })
  return finish(tx)
}

export function step(state: CoreState, event: HostEvent, now: number): Stepped<CoreState> {
  const tx = begin(state, now)
  if (late(state, event)) return finish(tx)
  if (SAID[event.kind] === true) heard(tx)
  const handle = EVENTS[event.kind] as (tx: Tx, event: HostEvent) => void
  handle(tx, event)
  showUnshown(tx)
  return finish(tx)
}

export function viewOf(state: CoreState): ViewState {
  return state.view
}
