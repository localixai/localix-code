//! What the chat draws, as the shared core keeps it: the view state (applied by the same reducer
//! as the editor's page, `@localix-code/view`), the route the tab shows, and the setup step and
//! notice the host posts. The core's messages are applied as they come; the page hears of them
//! at most once a frame, so a streamed reply costs one render per frame.
import type { HostMessage, Route, ViewState } from '@localix-code/contracts'
import { applyAll, EMPTY_STATE } from '@localix-code/view'
import { nextFrame } from '../chat-state'

/** A notice the core asked to show (a question waits, an action failed). */
export interface Notice {
  readonly level: 'info' | 'warning' | 'error'
  readonly text: string
}

export interface Shown {
  readonly view: ViewState
  readonly route: Route
  /** The step of installing localixd the window is at, null when none. */
  readonly setup: string | null
  readonly notice: Notice | null
}

export interface ViewStore {
  readonly snapshot: () => Shown
  readonly subscribe: (listener: () => void) => () => void
  readonly receive: (message: HostMessage) => void
  readonly notice: (notice: Notice | null) => void
  readonly setup: (step: string | null) => void
}

type Receivers = { readonly [K in HostMessage['type']]: (message: Extract<HostMessage, { type: K }>) => void }

export function viewStore(): ViewStore {
  let shown: Shown = { view: EMPTY_STATE, route: { kind: 'home' }, setup: null, notice: null }
  const listeners = new Set<() => void>()
  let waiting = false
  const changed = (next: Partial<Shown>) => {
    shown = { ...shown, ...next }
    if (waiting) return
    waiting = true
    nextFrame(() => {
      waiting = false
      for (const listener of listeners) listener()
    })
  }
  // A tab is one page: the messages of the editor's other surfaces have nothing to draw here.
  const none = () => {}
  const receivers: Receivers = {
    ops: (message) => changed({ view: applyAll(shown.view, message.ops) }),
    route: (message) => changed({ route: message.route }),
    setup: (message) => changed({ setup: message.step }),
    show: none, mentions: none, insert: none, focus: none, editor: none, links: none, icons: none,
    launch: none, picked: none,
  }
  return {
    snapshot: () => shown,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    receive(message) {
      const receive = receivers[message.type] as (message: HostMessage) => void
      receive(message)
    },
    notice: (notice) => changed({ notice }),
    setup: (setup) => changed({ setup }),
  }
}
