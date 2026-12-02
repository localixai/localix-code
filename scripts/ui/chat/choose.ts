//! A setting of the open chat's agent changed (ACP's config options: its model, its mode, a
//! switch): the menu checks the pick at once, the agent's answer is the options from then on, and
//! a move to another agent is said over the chat until it ends. A pick the agent refused is a
//! notice, and the options stay as they were.
import type { AcpApi } from '@localix-ai/localixd-sdk'
import { errorText } from './link'
import { movingTo } from './model-menu'
import { optionsOf, type Option } from './protocol'

type Value = string | boolean
type Status = { readonly icon: string; readonly tone: string; readonly words: string } | null

/** What a pick reads of the chat and changes in it. */
interface Chat {
  readonly session: string | null
  readonly options: readonly Option[]
  readonly status: Status | object | null
}

interface Given {
  readonly acp: () => AcpApi | null
  readonly read: () => Chat
  readonly patch: (change: Record<string, unknown>) => void
  readonly available: () => boolean
  readonly link: () => number
  readonly current: (link: number, session: string) => boolean
}

/** `choose(configId, value)` for the chat whose state `read` gives; whether the agent took it. */
export function createChoose({ acp, read, patch, available, link, current }: Given) {
  return async function choose(configId: string, value: Value): Promise<boolean | undefined> {
    const state = read()
    const session = state.session
    const api = acp()
    if (!session || !api || !available()) return undefined
    const at = link()
    // The menu checks the pick at once; a move to another agent is said until it ends.
    const to = movingTo(state.options, configId, value)
    const moving = to && { icon: 'plug', tone: 'calm', words: `Switching to ${to}…` }
    patch({ configuring: true, pending: { configId, value }, ...(moving ? { status: moving } : {}) })
    try {
      // A switch is set as a boolean; a select's value is one of its ids.
      const result = await api.request('session/set_config_option', typeof value === 'boolean'
        ? { sessionId: session, configId, type: 'boolean', value }
        : { sessionId: session, configId, type: 'id', value })
      if (current(at, session)) {
        const options = optionsOf(result.configOptions)
        patch({ options })
        return options.some((option) => option.id === configId && option.currentValue === value)
      }
    } catch (error) {
      if (current(at, session)) patch({ toast: { label: 'The setting did not change.', detail: errorText(error) } })
    } finally {
      if (current(at, session)) {
        patch({ configuring: false, pending: null, ...(moving && read().status === moving ? { status: null } : {}) })
      }
    }
    // A chat gone on to another session meanwhile, or a refusal, does not say whether it took.
    return undefined
  }
}
