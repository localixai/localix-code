/**
 * Localix Code for Obsidian: the composition. As the plugin loads it makes the parts every chat
 * shares (localixd's engine, the note the person is in, the notes' index and the agent's tools),
 * registers the chat's view with its commands, menus and settings, and passes on what Obsidian
 * says: the tab in front, a selection, the theme. Nothing of localixd runs until a chat is opened,
 * and closing one never ends its agent's turn: that goes on in the daemon.
 */
import { EditorView } from '@codemirror/view'
import type { SessionId } from '@localix-code/contracts'
import type { Log } from '@localix-code/runtime'
import { consoleLog, describeError } from '@localix-code/runtime'
import { addIcon, MarkdownView, Notice, Plugin } from 'obsidian'
import { mark } from 'virtual:localix-page'

import { obsidianTools } from './agent-tools.ts'
import { askOurs, obsidianCenter } from './center.ts'
import type { ChatPane, PaneParts } from './chat-pane.ts'
import { CHAT_ICON, CHAT_VIEW, ChatView } from './chat-view.ts'
import { Chats, registerCommands } from './commands.ts'
import { Engine } from './engine.ts'
import { pageAddress } from './frame.ts'
import { iconOf } from './mark.ts'
import { noteIndex } from './note-index.ts'
import { NoteTracker } from './note-tracker.ts'
import { Notes } from './notes.ts'
import { Reveal } from './reveal.ts'
import { LocalixSettingTab } from './settings-tab.ts'
import type { OwnSettings } from './settings.ts'
import { readSettings } from './settings.ts'
import { vaultFolder } from './vault-paths.ts'

/** Settings of Obsidian's window, which it does not write down for plugins. */
interface WithSettings {
  readonly setting?: { readonly open?: () => void; readonly openTabById?: (id: string) => void }
}

/** The log: what went wrong, in the developer console. */
const log: Log = { ...consoleLog, info: () => undefined }

/** Does what a command asked; what went wrong is said to the person. */
function run(work: Promise<unknown>): void {
  work.catch((error: unknown) => {
    log.error(describeError(error))
    return new Notice(`Localix Code: ${describeError(error)}`)
  })
}

export default class LocalixPlugin extends Plugin {
  private own: OwnSettings = readSettings(null)

  override async onload(): Promise<void> {
    this.own = readSettings(await this.loadData())
    addIcon(CHAT_ICON, iconOf(mark))
    const vault = vaultFolder(this.app)
    const chats = new Chats(this, vault)
    const parts = this.parts(vault)
    this.registerView(CHAT_VIEW, (leaf) => new ChatView(leaf, parts))
    registerCommands(this, chats, run)
    this.addSettingTab(
      new LocalixSettingTab(this.app, this, {
        now: () => this.own,
        change: async (changed) => {
          this.own = { ...this.own, ...changed }
          await this.saveData(this.own)
        },
        openChat: () => {
          this.settingsWindow('close')
          run(chats.tell({ type: 'show', screen: 'settings' }))
        },
      }),
    )
    this.follow(parts)
  }

  private parts(vault: string): PaneParts {
    const { app } = this
    const page = pageAddress()
    const reveal = new Reveal(app, vault)
    const tracker = new NoteTracker(app, vault)
    const engine = new Engine({
      settings: () => this.own,
      center: obsidianCenter(),
      memory: {
        get: (key) => app.loadLocalStorage(key) as unknown,
        update: async (key, value) => app.saveLocalStorage(key, value),
      },
      log,
      takeOurs: async (link) => {
        if (!(await askOurs(app, link))) return false
        this.own = { ...this.own, daemonPath: link }
        await this.saveData(this.own)
        return true
      },
      openPlugins: () => this.settingsWindow('community-plugins'),
    })
    this.register(() => {
      engine.dispose()
      tracker.dispose()
      page.release()
    })
    return {
      app,
      vault,
      reveal,
      tracker,
      engine,
      log,
      page: page.url,
      version: this.manifest.version,
      notes: new Notes(app, vault),
      tools: obsidianTools({ app, vault, reveal, index: noteIndex(app) }),
      actions: {
        install: () => engine.install(),
        settings: () => this.settingsWindow(this.manifest.id),
      },
      notify: (pane, text, session) => this.notify(pane, text, session),
    }
  }

  /** What Obsidian says while the plugin runs. */
  private follow({ tracker, engine }: PaneParts): void {
    const { workspace } = this.app
    this.registerEvent(workspace.on('active-leaf-change', tracker.changed))
    this.registerEvent(workspace.on('file-open', tracker.changed))
    this.registerEditorExtension(
      EditorView.updateListener.of((update) => {
        if (update.selectionSet || update.focusChanged) tracker.changed()
      }),
    )
    const dress = (): void => {
      for (const view of this.views()) view.dress()
    }
    this.registerEvent(workspace.on('css-change', dress))
    this.registerEvent(workspace.on('layout-change', dress))
    this.registerDomEvent(window, 'focus', () => engine.focused())
    workspace.onLayoutReady(tracker.changed)
    // What is typed reaches the disk, where the agent reads it, before a message can be sent.
    this.registerEvent(
      workspace.on('active-leaf-change', (leaf) => {
        if (leaf?.view instanceof ChatView) this.saveNotes()
      }),
    )
  }

  private saveNotes(): void {
    this.app.workspace.iterateAllLeaves(({ view }) => {
      if (view instanceof MarkdownView)
        view.save().catch((error: unknown) => log.warn(`saving a note: ${describeError(error)}`))
    })
  }

  private views(): readonly ChatView[] {
    return this.app.workspace
      .getLeavesOfType(CHAT_VIEW)
      .flatMap(({ view }) => (view instanceof ChatView ? [view] : []))
  }

  /**
   * A chat's word while none is in sight, said once however many chats are open: each hears it.
   * A press opens the chat on it.
   */
  private notify(pane: ChatPane, text: string, session: SessionId | null): void {
    const panes = this.views().map((view) => view.chat())
    if (panes[0] !== pane || panes.some((each) => each.shown())) return
    const notice = new Notice(text)
    notice.containerEl.addEventListener('click', () => {
      const leaf = this.app.workspace.getLeavesOfType(CHAT_VIEW)[0]
      if (leaf !== undefined) void this.app.workspace.revealLeaf(leaf)
      if (session !== null) pane.tell({ type: 'route', route: { kind: 'session', session } })
    })
  }

  /** Obsidian's Settings on the tab `id`, or closed. */
  private settingsWindow(id: string): void {
    const { setting } = this.app as WithSettings & { readonly setting?: { close?: () => void } }
    if (id === 'close') return setting?.close?.()
    setting?.open?.()
    setting?.openTabById?.(id)
  }
}
