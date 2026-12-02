//! The agent's questions to the person: `session/request_permission`, the one request localixd
//! puts to the chat, for its own session or a subagent's. Each waits as an ask over the composer until the person answers it, the
//! chat's turn is stopped (every ask cancelled), or localixd withdraws it (`$/cancel_request`,
//! or the link ended), which takes the ask away. The chat offers nothing else: an elicitation or
//! a device's `_ai.localix/access/ask` has no handler here and is answered "method not found",
//! and since the chat advertises no elicitation, none is put to it.
import type {
  HandlerContext,
  RequestPermissionOutcome,
  RequestPermissionRequest,
  RequestPermissionResponse,
  RpcId,
} from '@localix-ai/localixd-sdk'
import { askOf, type Ask } from './protocol'

/** What the asks read of the chat and change in it. */
interface Chat {
  readonly linked: boolean
  readonly session: string | null
  readonly asks: readonly Ask[]
  /** The chat's subagents by id: one that runs as its own session asks under that id. */
  readonly subs: Readonly<Record<string, unknown>>
}

interface Given {
  readonly read: () => Chat
  readonly patch: (change: { asks: Ask[] }) => void
  /** The call an ask is about, shown in the transcript where it stands. */
  readonly tool: (ask: Ask) => void
}

const cancelled: RequestPermissionResponse = { outcome: { outcome: 'cancelled' } }

export function createAsks({ read, patch, tool }: Given) {
  const waiting = new Map<RpcId, (outcome: RequestPermissionOutcome) => void>()
  const drop = (id: RpcId) => {
    waiting.delete(id)
    patch({ asks: read().asks.filter((ask) => ask.id !== id) })
  }
  /** Answers ask `id` with `outcome`; nothing when it is no longer asked. */
  function answer(id: RpcId, outcome: RequestPermissionOutcome) {
    const reply = waiting.get(id)
    if (!reply || !read().asks.some((ask) => ask.id === id)) return
    drop(id)
    reply(outcome)
  }
  /** The handler of `session/request_permission`: an ask for the chat's own session or for one of
   *  its subagents' own sessions, waiting for the person; any other is cancelled at once. A
   *  subagent's call is shown in its own transcript by its own updates, not in the chat's. */
  function asked(params: RequestPermissionRequest, { id, signal }: HandlerContext): Promise<RequestPermissionResponse> {
    const state = read()
    const own = !params.sessionId || params.sessionId === state.session
    const sub = !own && Object.hasOwn(state.subs, params.sessionId)
    if (!state.linked || (!own && !sub)) return Promise.resolve(cancelled)
    const ask = askOf(id, params)
    if (own && params.subject?.type === 'tool_call') tool(ask)
    patch({ asks: [...state.asks, ask] })
    return new Promise((resolve, reject) => {
      waiting.set(id, (outcome) => resolve({ outcome }))
      // localixd withdrew it: the ask goes, and the peer answers that it was cancelled.
      signal.addEventListener('abort', () => {
        if (!waiting.has(id)) return
        drop(id)
        reject(signal.reason)
      }, { once: true })
    })
  }
  return {
    asked,
    answer,
    /** Every ask cancelled, as the chat's turn is stopped. */
    cancelAll() {
      for (const ask of read().asks) answer(ask.id, { outcome: 'cancelled' })
    },
    /** The link ended: what waited is let go, the peer has already given up on it. */
    clear() {
      waiting.clear()
    },
  }
}
