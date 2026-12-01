//! The chats of the folder, newest first: read whole from localixd (`session/list`) and kept as
//! each change is told (`_ai.localix/sessions/changed`), each with its agent and its turn read
//! from our `_meta` (`listed`). A read that a change or a newer read overtook is dropped, so the
//! list never goes back to what it was. A change that says the open chat's turn is idle settles a
//! reply the agent began on its own (`settle`): no prompt of ours is answered for such a turn, so
//! nothing else would end it.
import type { AcpApi, SessionsChangedNotification } from '@localix-ai/localixd-sdk'
import { listed, type Listed } from './protocol'

/** What the list reads of the chat and changes in it. */
interface Chat {
  readonly folder: string
  readonly session: string | null
  readonly title: string
  readonly busy: boolean
  readonly sessions: readonly Listed[]
}

interface Given {
  /** Plain ACP on the link, or null while there is none. */
  readonly acp: () => AcpApi | null
  readonly read: () => Chat
  readonly patch: (change: { sessions: Listed[]; title?: string }) => void
  /** The number of the link now: an answer for an older one changes nothing. */
  readonly link: () => number
  readonly settle?: () => void
}

export function createSessionList({ acp, read, patch, link, settle = () => {} }: Given) {
  let request = 0
  let changes = 0
  async function list() {
    const api = acp()
    if (!api) return
    const at = link()
    const asked = ++request
    const seen = changes
    try {
      const result = await api.request('session/list', { cwd: read().folder })
      if (at === link() && asked === request && seen === changes) {
        const sessions = result.sessions.map(listed)
        // A chat opened before the list came (the tab's own, as it comes back) takes its title.
        const { session, title } = read()
        const named = title === 'Chat' && sessions.find((item) => item.sessionId === session)?.title
        patch({ sessions, ...(named ? { title: named } : {}) })
      }
    } catch { /* Keep the last known list if its refresh fails. */ }
  }
  function changed({ session: entry, op }: SessionsChangedNotification) {
    const state = read()
    const session = entry ? listed(entry) : null
    if (session && session.sessionId === state.session && session.turn?.state === 'idle' && !state.busy) settle()
    if (!session || session.cwd !== state.folder) return
    changes++
    const sessions = state.sessions.filter((item) => item.sessionId !== session.sessionId)
    if (op !== 'deleted') sessions.push(session)
    sessions.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
    patch({ sessions, ...(session.sessionId === state.session && session.title
      ? { title: session.title } : {}) })
  }
  return { list, changed }
}
