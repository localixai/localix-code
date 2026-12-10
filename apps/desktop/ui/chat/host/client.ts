//! The chat's client: the shared core (`@localix-code/core`), run in the tab's page by the
//! runtime's loop, the same one the editor's extension runs. The window owns the process (it
//! starts `localixd acp`, installs it, ends it with the tab); the page is the core's host for the
//! rest: the link over the window's pipe, a timer, the tab's one view, the chat it keeps. What the
//! core posts to its view goes to the page's store (`@localix-code/ui`), and what the person does
//! comes back from it as intents. Files are read and written back (an undo) through localixd
//! (`files.ts`); what only an editor has (its diff editors, its status bar) the app leaves out,
//! so the chat offers no control that asks for it.
import { iconTheme } from './icons'
import type { ActiveEditor, ContextRef, CoreIntent, HostMessage, Intent, Screen, ViewId, WorkspaceView } from '@localix-code/contracts'
import { decodeHostMessage, promptKey, SCREENS, sessionId, viewId } from '@localix-code/contracts'
import type { CoreState, HostEvent, Persisted } from '@localix-code/core'
import { init, step } from '@localix-code/core'
import type { Log } from '@localix-code/runtime'
import { createLoop, DaemonLink, effectHandlers, hostAbilities, intentHandlers, routeIntent, runEffect } from '@localix-code/runtime'
import { windowServer, type Begun } from '../link'
import { projectFiles } from './files'
import { comparePorts } from './compare'
import { linkFrames } from './frames'
import { appIntents, appReaders } from './intents'
import type { FoundFile } from './mentions'
import type { MenuEntry } from './branches'
import { createWindow, sightOf, type Editor, type Sources } from './window'

/** How a session names the window's MCP server: the agent sees its tools as this server's. */
const WINDOW_TOOLS = 'localix-code'

/** The tab's one view: a tab is one page. */
export const TAB = viewId('tab') as ViewId

/** A notice the core asked to show: a question waits, an action failed. */
export interface Notice {
  readonly level: 'info' | 'warning' | 'error'
  readonly text: string
}

export interface ClientDeps {
  /** What the core says to the tab's view, for the page's store. */
  readonly post: (message: HostMessage) => void
  /** A notice for the person. */
  readonly notify: (notice: Notice) => void
  /** A message to localixd, as JSON text, through the window's pipe. */
  readonly wire: (text: string) => void
  /** An ask of the window's own (`llx`). */
  readonly send: (ask: Record<string, unknown>) => void
  /** Asks the window for a new link: the core restarts localixd after it stopped. */
  readonly relink: () => void
  /** Asks the window to bring the localixd it keeps up to date now, then link again (a
   *  problem's Install); it answers `newest` when no release is newer. */
  readonly update: () => void
  /** Text for the clipboard. */
  readonly copy: (text: string) => void
  /** The window's own menu, its foot at the page's point `x`, `y` (the pages' kit). */
  readonly menu: (x: number, y: number, entries: readonly MenuEntry[]) => void
  readonly clock?: () => number
  readonly log?: Log
}

const consoleLog: Log = {
  debug: () => {},
  info: (message) => console.info(message),
  warn: (message) => console.warn(message),
  error: (message) => console.error(message),
}

/** The tab's folder as the core's workspace: the one folder new chats start in, its uncommitted
 *  count and its Git, as the window last told them. */
const workspaceOf = (folder: string, sources: Pick<Sources, 'changes' | 'git'>): WorkspaceView => ({
  folders: folder ? [{ name: folder.split('/').filter(Boolean).at(-1) ?? folder, path: folder }] : [],
  problems: { errors: 0, warnings: 0 },
  changes: sources.changes,
  git: sources.git?.view ?? null,
})

/** The session's open file as the page's composer offers it, its selection when there is one. */
const activeEditor = (editor: Editor | null): ActiveEditor | null =>
  editor && { path: editor.path, label: editor.path.split('/').at(-1) ?? editor.path, language: '', selection: editor.lines }

/** The paths a `dropped` frame names: files let go over the chat. */
const droppedPaths = (data: unknown): string[] => {
  const paths = typeof data === 'object' && data !== null ? (data as { readonly paths?: unknown }).paths : null
  return Array.isArray(paths) ? paths.filter((path): path is string => typeof path === 'string' && path !== '') : []
}

const isFound = (value: unknown): value is FoundFile =>
  typeof value === 'object' && value !== null && typeof (value as FoundFile).path === 'string' &&
  ((value as FoundFile).kind === 'file' || (value as FoundFile).kind === 'dir')

export function createClient(deps: ClientDeps) {
  const clock = deps.clock ?? Date.now
  const log = deps.log ?? consoleLog
  const queued: HostEvent[] = []
  let feedLoop: ((event: HostEvent) => void) | null = null
  const feed = (event: HostEvent) => (feedLoop ? feedLoop(event) : queued.push(event))
  // The window says which build it is as a link begins; `initialize` names it from then on.
  const client = { name: 'localix-code', title: 'Localix Code', version: '' }
  const link = new DaemonLink({
    feed, log, client,
  })
  let opened = false
  // A screen the window's bar asked before the page's view opened: shown again after its route.
  let asked: Screen | null = null
  let project = ''
  const window = createWindow(deps.send)
  // What the chat sits beside, told to the composer when it changes: it offers it as context, as
  // it offers the open file (`useImplicit`). The window says its sources on every change.
  let sight = 'null'
  const offerSight = (now: ContextRef | null) => {
    const said = JSON.stringify(now)
    if (said === sight) return
    sight = said
    deps.post({ type: 'sight', sight: now })
  }
  const began = ({ folder, kept, version, mcp }: Begun) => {
    window.reset()
    project = folder
    if (version) client.version = version
    // Each link begins with the window's tools granted anew: every session it opens gets them.
    const served = windowServer(mcp)
    feed({ kind: 'mcp', servers: served ? [{ type: 'http', name: WINDOW_TOOLS, url: served.url, headers: [{ name: 'Authorization', value: `Bearer ${served.token}` }] }] : [] })
    feed({ kind: 'workspace', workspace: workspaceOf(folder, window.sources()) })
    if (opened) return
    opened = true
    const kept_ = kept ? sessionId(kept) : null
    feed({ kind: 'view.opened', view: TAB, route: kept_ ? { kind: 'session', session: kept_ } : { kind: 'home' } })
  }
  const frames = linkFrames({ feed, open: (transport) => link.open(transport), wire: deps.wire, began,
    setup: (step) => deps.post({ type: 'setup', step }) })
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
  const compare = comparePorts(deps.send)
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
    post: (_view, message) => {
      deps.post(message)
      // The route a page is told as its view opens shuts any panel over it: one the window's bar
      // asked before that is shown again after it.
      if ('route' in message && asked !== null) {
        deps.post({ type: 'show', screen: asked })
        asked = null
      }
      queueMicrotask(startDue)
    },
    ...projectFiles(link.request, () => project),
    ...compare,
    notify: (level, text) => deps.notify({ level, text }),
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
  const search = async (query: string): Promise<readonly FoundFile[]> => {
    if (!project) return []
    const found = await link.request('_ai.localix/files/search', { root: project, query, limit: 30 })
    const matches = (found as { readonly matches?: unknown }).matches
    return Array.isArray(matches) ? matches.filter(isFound) : []
  }
  const intentDeps = { window, send: deps.send, post: deps.post, search, folder: () => project, copy: deps.copy, menu: deps.menu, log, update: deps.update,
    toCore: (view: ViewId, intent: CoreIntent) => feed({ kind: 'intent', view, intent }) }
  const answers = appIntents(intentDeps)
  const intents = intentHandlers(answers, (view, intent) => feed({ kind: 'intent', view, intent }))
  // A first message the window gave this chat (a board's card run in it): sent once, as a new
  // session, as soon as localixd has greeted the chat in its project.
  let start: string | null = null
  function startDue() {
    if (start === null || !project || !loop.state()?.conn.greeted) return
    const parts = [{ kind: 'text' as const, text: start }]
    start = null
    const key = promptKey(`start-${clock()}`)
    if (key) routeIntent(intents, TAB, { type: 'session.new', harness: null, cwd: null, prompt: { key, parts }, model: null })
  }
  loop.start(init(null, clock()))
  feedLoop = loop.feed
  // Of a problem with localixd, the window does only the install: it keeps localixd itself.
  const own = { daemon: ['install' as const] }
  loop.feed({ kind: 'host', host: hostAbilities({ answers, readers: appReaders(intentDeps), ports: compare, own }) })
  for (const event of queued.splice(0)) loop.feed(event)
  return {
    link,
    /** One frame of the window's: the link's, or the window side's; false for neither. */
    frame: (name: string, data: unknown, from?: number) => {
      if (frames.frame(name, data, from)) return true
      if (name === 'icons') {
        deps.post({ type: 'icons', theme: iconTheme(data) })
        return true
      }
      if (name === 'tips') {
        // What the window offers over the composer: the whole list each time, none when unread.
        const told = decodeHostMessage({ type: 'tips', tips: data })
        deps.post(told?.type === 'tips' ? told : { type: 'tips', tips: [] })
        return true
      }
      if (name === 'start') {
        const prompt = (data as { readonly prompt?: unknown } | null)?.prompt
        start = typeof prompt === 'string' && prompt !== '' ? prompt : null
        startDue()
        return true
      }
      if (name === 'show') {
        // A screen of the chat's own, as the person asked from the window's bar.
        const screen = (data as { readonly screen?: unknown } | null)?.screen
        const known = SCREENS.find((one) => one === screen)
        if (known) deps.post({ type: 'show', screen: known })
        if (known && !opened) asked = known
        return true
      }
      if (name === 'newest') {
        feed({ kind: 'newest' })
        return true
      }
      if (name === 'dropped') {
        deps.post({ type: 'insert', parts: droppedPaths(data).map((path) => ({ kind: 'ref', ref: { kind: 'file', path, lines: null } })) })
        return true
      }
      if (!window.frame(name, data)) return false
      if (name === 'editor') deps.post({ type: 'editor', editor: activeEditor(window.editor()) })
      if (name === 'sources' && project) feed({ kind: 'workspace', workspace: workspaceOf(project, window.sources()) })
      if (name === 'sources') offerSight(sightOf(window.sources()))
      return true
    },
    /** The window's side: what it last told (the open file, the sources) and who hears it. */
    window,
    /** What the person did, as the core's intent from the tab. */
    act: (intent: Intent) => routeIntent(intents, TAB, intent),
    state: loop.state,
  }
}

type Client = ReturnType<typeof createClient>
