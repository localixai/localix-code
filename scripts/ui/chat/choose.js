//! A setting of the open chat's agent changed (ACP's config options: its model, its mode, a
//! switch): the menu checks the pick at once, the agent's answer is the options from then on, and
//! a move to another agent is said over the chat until it ends. A pick the agent refused is a
//! notice, and the options stay as they were.
import { movingTo } from './model-menu'

/** `choose(configId, value)` for the chat whose state `read` gives; whether the agent took it. */
export function createChoose({ call, read, patch, available, link, current }) {
  return async function choose(configId, value) {
    const state = read()
    const session = state.session
    if (!session || !available()) return
    const at = link()
    // The menu checks the pick at once; a move to another agent is said until it ends.
    const to = movingTo(state.options, configId, value)
    const moving = to && { icon: 'plug', tone: 'calm', words: `Switching to ${to}…` }
    patch({ configuring: true, pending: { configId, value }, ...(moving ? { status: moving } : {}) })
    try {
      // A switch is set with its type; a select's value is an id, the type left to the default.
      const result = await call('session/set_config_option', typeof value === 'boolean'
        ? { sessionId: session, configId, type: 'boolean', value } : { sessionId: session, configId, value })
      if (current(at, session) && result?.configOptions) {
        patch({ options: result.configOptions })
        return result.configOptions.some((option) => option.id === configId && option.currentValue === value)
      }
    } catch (error) {
      if (current(at, session)) patch({ toast: { label: 'The setting did not change.', detail: error.message } })
    } finally {
      if (current(at, session)) {
        patch({ configuring: false, pending: null, ...(moving && read().status === moving ? { status: null } : {}) })
      }
    }
  }
}
