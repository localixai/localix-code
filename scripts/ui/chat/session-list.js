//! The chats of the folder, newest first: read whole from localixd (`session/list`) and kept as
//! each change is told (`_ai.localix/sessions/changed`). A read that a change or a newer read
//! overtook is dropped, so the list never goes back to what it was. A change that says the open
//! chat's turn is idle settles a reply the agent began on its own (`settle`): no prompt of ours
//! is answered for such a turn, so nothing else would end it.

export function createSessionList({ call, read, patch, link, settle = () => {} }) {
  let request = 0
  let changes = 0
  async function list() {
    const at = link()
    const asked = ++request
    const seen = changes
    try {
      const result = await call('session/list', { cwd: read().folder })
      if (at === link() && asked === request && seen === changes) {
        const sessions = result?.sessions || []
        // A chat opened before the list came (the tab's own, as it comes back) takes its title.
        const { session, title } = read()
        const named = title === 'Chat' && sessions.find((item) => item.sessionId === session)?.title
        patch({ sessions, ...(named ? { title: named } : {}) })
      }
    } catch { /* Keep the last known list if its refresh fails. */ }
  }
  function changed({ session, op } = {}) {
    const state = read()
    const turn = session?._meta?.['ai.localix/turn']
    if (session && session.sessionId === state.session && turn?.state === 'idle' && !state.busy) settle()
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
