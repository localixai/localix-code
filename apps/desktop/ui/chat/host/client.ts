//! The chat's client: the shared core (`@localix-code/core`), run in the tab's page by the
//! runtime's loop, the same one the editor's extension runs. The window owns the process (it
//! starts `localixd acp`, installs it, ends it with the tab); the page is the core's host for the
//! rest: the link over the window's pipe, a timer, the tab's one view, the chat it keeps. What
//! only an editor does (its diff editors, its status bar, writing a file back) is nothing here.
import type { Intent, ViewId, WorkspaceView } from '@localix-code/contracts'
import { sessionId, viewId } from '@localix-code/contracts'
import type { CoreState, HostEvent, Persisted } from '@localix-code/core'
import { init, step } from '@localix-code/core'
import type { Log } from '@localix-code/runtime'
import { createLoop, DaemonLink, effectHandlers, runEffect } from '@localix-code/runtime'
import type { Begun } from '../link'
import { linkFrames } from './frames'
import { viewStore } from './store'

/** The tab's one view: a tab is one page. */
export const TAB = viewId('tab') as ViewId

export interface ClientDeps {
  /** A message to localixd, as JSON text, through the window's pipe. */
  readonly wire: (text: string) => void
  /** An ask of the window's own (`llx`). */
  readonly send: (ask: Record<string, unknown>) => void
  /** Asks the window for a new link: the core restarts localixd after it stopped. */
  readonly relink: () => void
  /** This build's version, as `initialize` names the client. */
  readonly version: string
  readonly clock?: () => number
  readonly log?: Log
}

const consoleLog: Log = {
  debug: () => {},
  info: (message) => console.info(message),
  warn: (message) => console.warn(message),
  error: (message) => console.error(message),
}

/** The tab's folder as the core's workspace: the one folder new chats start in. */
export const workspaceOf = (folder: string, changes = 0): WorkspaceView => ({
  folders: folder ? [{ name: folder.split('/').filter(Boolean).at(-1) ?? folder, path: folder }] : [],
  problems: { errors: 0, warnings: 0 },
  changes,
})

export function createClient(deps: ClientDeps) {
  const clock = deps.clock ?? Date.now
  const log = deps.log ?? consoleLog
  const store = viewStore()
  const queued: HostEvent[] = []
  let feedLoop: ((event: HostEvent) => void) | null = null
  const feed = (event: HostEvent) => (feedLoop ? feedLoop(event) : queued.push(event))
  const link = new DaemonLink({
    feed, log, client: { name: 'llxcode', title: 'Localix Code', version: deps.version },
    // The chat draws no form or link question yet: localixd asks it none.
    capabilities: {},
  })
  let opened = false
  const began = ({ folder, kept }: Begun) => {
    feed({ kind: 'workspace', workspace: workspaceOf(folder) })
    if (opened) return
    opened = true
    const kept_ = kept ? sessionId(kept) : null
    feed({ kind: 'view.opened', view: TAB, route: kept_ ? { kind: 'session', session: kept_ } : { kind: 'home' } })
  }
  const frames = linkFrames({ feed, open: (transport) => link.open(transport), wire: deps.wire, began,
    setup: store.setup })
  // The window starts the first link as the page says it is ready; the core's later starts are
  // restarts, asked of the window once the link it had is gone.
  let first = true
  let due: ReturnType<typeof setTimeout> | undefined
  const kept = { session: null as string | null }
  const keep = (persisted: Persisted) => {
    const route = persisted.routes[TAB]
    const session = route?.kind === 'session' ? route.session : null
    if (session === kept.session) return
    kept.session = session
    deps.send({ llx: 'keep', session })
  }
  const handlers = effectHandlers({
    feed,
    daemon: {
      start: async () => {
        if (first) first = false
        else if (!frames.alive()) deps.relink()
      },
      stop: async () => {},
    },
    link,
    post: (_view, message) => store.receive(message),
    read: async () => null,
    diff: async () => {},
    changes: async () => {},
    write: async () => false,
    notify: (level, text) => store.notice({ level, text }),
    status: () => {},
    persist: keep,
    timer: (at) => {
      clearTimeout(due)
      if (at !== null) due = setTimeout(() => feed({ kind: 'due' }), Math.max(0, at - clock()))
    },
    log,
  })
  const loop = createLoop<CoreState>({
    step,
    run: (effect) => runEffect(handlers, effect),
    clock,
    onError: (effect, error) => log.error(`${effect.kind}: ${error instanceof Error ? error.message : String(error)}`),
  })
  loop.start(init(null, clock()))
  feedLoop = loop.feed
  for (const event of queued.splice(0)) loop.feed(event)
  return {
    store,
    link,
    frame: frames.frame,
    /** What the person did, as the core's intent from the tab. */
    act: (intent: Intent) => feed({ kind: 'intent', view: TAB, intent: intent as Extract<HostEvent, { kind: 'intent' }>['intent'] }),
    state: loop.state,
  }
}

export type Client = ReturnType<typeof createClient>
