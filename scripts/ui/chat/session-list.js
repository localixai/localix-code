//! The chats of the folder, newest first: read whole from localixd (`session/list`) and kept as
//! each change is told (`_ai.localix/sessions/changed`). A read that a change or a newer read
//! overtook is dropped, so the list never goes back to what it was.

export function createSessionList({ call, read, patch, link }) {
  let request = 0
  let changes = 0
  async function list() {
    const at = link()
    const asked = ++request
    const seen = changes
    try {
      const result = await call('session/list', { cwd: read().folder })
      if (at === link() && asked === request && seen === changes) {
        patch({ sessions: result?.sessions || [] })
      }
    } catch { /* Keep the last known list if its refresh fails. */ }
  }
  function changed({ session, op } = {}) {
    const state = read()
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
