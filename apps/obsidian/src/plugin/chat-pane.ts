/**
 * One chat: the shared page client (the runtime's `createPageClient`) with the vault as its folder
 * and a `localixd acp` of its own, and the page in a frame, connected. It keeps a copy of the
 * page's state for what Obsidian draws itself (the tab's title), and what the page saved of itself,
 * so a leaf moved, or Obsidian opened again, comes back to the same chat and the same words.
 */
import type {
  DraftPart,
  HostMessage,
  Route,
  SessionId,
  ViewId,
  ViewState,
} from '@localix-code/contracts'
import { viewId } from '@localix-code/contracts'
import type { Held, StatusView } from '@localix-code/core'
import { attentionOf, hold, NOTHING_HELD } from '@localix-code/core'
import type { PageClient, Toolbox } from '@localix-code/runtime'
import { createPageClient, pageActions, pageReaders } from '@localix-code/runtime'
import { applyAll, EMPTY_STATE, routeTitle } from '@localix-code/view'

import type { FromPage, Place } from '../bridge.ts'
import { obsidianServer } from './agent-tools.ts'
import { droppedPaths } from './dropped.ts'
import type { Engine } from './engine.ts'
import { PRODUCT } from './engine.ts'
import { PageFrame } from './frame.ts'
import type { ObsidianParts } from './intents.ts'
import { noteReaders, obsidianIntents } from './intents.ts'

/** Each chat has one view, its page. */
const VIEW = viewId('obsidian') as ViewId

export interface PaneParts extends ObsidianParts {
  readonly engine: Engine
  readonly vault: string
  readonly version: string
  readonly page: string
  readonly tools: Toolbox
  /** Tells the person what happened in a chat none of whose pages is in sight. */
  readonly notify: (pane: ChatPane, text: string, session: SessionId | null) => void
}

export interface PanePorts {
  readonly place: () => Place
  /** The title changed, or what is kept did. */
  readonly changed: () => void
  /** The keyboard came into the chat. */
  readonly focused: () => void
}

const isRoute = (saved: unknown): saved is { readonly route: Route } =>
  typeof saved === 'object' && saved !== null && 'route' in saved

type Heard = { readonly [K in FromPage['type']]: (m: Extract<FromPage, { type: K }>) => void }

export class ChatPane {
  private readonly client: PageClient
  private readonly frame: PageFrame
  private readonly stops: readonly (() => void)[]
  private state: ViewState = EMPTY_STATE
  private named = ''
  /** What waits for the page to come up: a command's words, a chat to show. */
  private waiting: HostMessage[] = []
  private up = false
  /** What waits for the person while the chat is out of sight, and how the chats stood last. */
  private waits: Held = NOTHING_HELD
  private stood: StatusView | null = null
  /** The chat that asked last, for the press on the notice. */
  private asker: SessionId | null = null

  constructor(
    parent: HTMLElement,
    private readonly parts: PaneParts,
    private readonly ports: PanePorts,
    private kept: unknown,
  ) {
    // The frame first: the client speaks as it is made, and the page asks once it has loaded.
    this.frame = new PageFrame(parent, {
      url: parts.page,
      saved: () => this.kept,
      place: ports.place,
      heard: (message) => (this.heard[message.type] as (m: FromPage) => void)(message),
    })
    this.client = this.connect()
    this.stops = [
      parts.engine.join(() => this.back()),
      parts.tracker.onChange((editor) => this.post({ type: 'editor', editor })),
    ]
  }

  /** What the page saved, for the workspace. */
  saved(): unknown {
    return this.kept
  }

  title(): string {
    return this.named
  }

  shown(): boolean {
    return this.frame.shown()
  }

  /** The theme changed, or the leaf moved between a dock and the notes. */
  dress(): void {
    this.frame.post({ type: 'dress' })
    this.frame.post({ type: 'place', place: this.ports.place() })
  }

  /** A message of a command's, held until the page is there. */
  tell(message: HostMessage): void {
    if (this.up) this.post(message)
    else this.waiting.push(message)
  }

  /** Puts `parts` into the message being written, and the keyboard with them. */
  insert(parts: readonly DraftPart[]): void {
    this.tell({ type: 'insert', parts })
    this.focus()
  }

  focus(): void {
    this.frame.focus()
    this.tell({ type: 'focus' })
  }

  async dispose(): Promise<void> {
    for (const stop of this.stops) stop()
    this.frame.dispose()
    await this.client.close()
  }

  private route(): Route | null {
    return isRoute(this.kept) ? this.kept.route : null
  }

  private connect(): PageClient {
    const { parts } = this
    const { engine } = parts
    return createPageClient({
      post: (message) => this.fromClient(message),
      daemon: (link) => engine.daemon(link),
      folder: parts.vault,
      client: { name: 'localix-code-obsidian', title: PRODUCT, version: parts.version },
      view: VIEW,
      answers: (deps) =>
        obsidianIntents({ ...deps, post: (message) => this.post(message) }, parts, {
          view: VIEW,
          route: () => this.route(),
          up: () => this.ready(),
        }),
      readers: () => pageReaders(parts.log, noteReaders(parts)),
      daemonActions: pageActions(parts.actions),
      log: parts.log,
      mcp: { server: obsidianServer(), tools: () => parts.tools },
      ports: {
        // A question of a chat the page is not on (`info`) is among what waits (`stands`).
        notify: (level, text, session) => {
          if (level === 'info') this.asker = session
          else parts.notify(this, text, session)
        },
        status: (status) => this.stands(status),
      },
    })
  }

  /** How the chats stand: what waits for the person is said once while no chat is in sight, the
   *  chat this pane is on too, which the core takes for one they see. */
  private stands(status: StatusView): void {
    const before = attentionOf(this.waits)
    this.waits = hold(this.waits, this.stood, status, this.shown())
    this.stood = status
    const now = attentionOf(this.waits)
    if (now !== null && now.title !== before?.title) this.parts.notify(this, now.title, this.asker)
    if (now === null) this.asker = null
  }

  private post(message: HostMessage): void {
    this.frame.post({ type: 'host', message })
  }

  private fromClient(message: HostMessage): void {
    this.post(message)
    if (!('ops' in message)) return
    this.state = applyAll(this.state, message.ops)
    this.rename()
  }

  /** The person came back to the window: localixd may be installed or updated by
   *  now, or the connection gone. */
  private back(): void {
    const { phase, problem } = this.state.connection
    const mended =
      phase === 'missing' || (phase === 'failed' && problem?.actions.includes('install'))
    if (mended) return this.client.hostEvent({ kind: 'retry' })
    this.client.hostEvent({ kind: 'presence', shown: true, online: true, away: 0, moved: false })
  }

  /** The tab says the chat's name. */
  private rename(): void {
    const { title } = routeTitle(this.route() ?? { kind: 'home' }, this.state)
    if (title === this.named) return
    this.named = title
    this.ports.changed()
  }

  /** The page is there: what waited for it is told. */
  private ready(): void {
    this.up = true
    for (const message of this.waiting.splice(0)) this.post(message)
  }

  private readonly heard: Heard = {
    intent: ({ intent }) => this.client.act(intent),
    saved: ({ saved }) => {
      this.kept = saved
      this.rename()
      this.ports.changed()
    },
    focused: () => this.ports.focused(),
    dropped: ({ text }) => {
      const { app, reveal } = this.parts
      const parts = droppedPaths(text).flatMap((path): DraftPart[] => {
        const note = app.metadataCache.getFirstLinkpathDest(path, '')
        const found = note?.path ?? path
        const whole = `${this.parts.vault}/${found}`
        if (reveal.find(whole) === null) return []
        return [
          {
            kind: 'ref',
            ref:
              note === null
                ? { kind: 'folder', path: whole }
                : { kind: 'file', path: whole, lines: null },
          },
        ]
      })
      if (parts.length > 0) this.insert(parts)
    },
    warn: ({ text }) => this.parts.log.warn(text),
    browse: ({ url }) => void window.open(url),
  }
}
