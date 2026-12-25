/**
 * The chat's entries in Obsidian: its commands, two of them with a key Obsidian leaves free, the
 * ribbon where a person shows it, a button at the top of every note, and Add to Chat in a note's and
 * an editor's menus. Each finds the chat in sight, else opens one in the right dock. As the person turns the plugin on, the chat opens by itself and says
 * where it is from then on (`welcome`).
 */
import type { DraftPart, HostMessage } from '@localix-code/contracts'
import type { Hotkey, MarkdownFileInfo, Plugin, WorkspaceLeaf } from 'obsidian'
import { MarkdownView, Notice, Platform, TFile, TFolder } from 'obsidian'

import type { ChatPane } from './chat-pane.ts'
import { CHAT_ICON, CHAT_VIEW, ChatView } from './chat-view.ts'
import { selectedLines } from './note-tracker.ts'
import { wholePath } from './vault-paths.ts'

/** The keys the chat comes with; the person changes them in Settings › Hotkeys. */
const KEYS = { open: 'L', add: 'A' } as const
const hotkeys = (key: string): Hotkey[] => [{ modifiers: ['Mod', 'Shift'], key }]
/** A key of the chat as this system writes it. */
export const keyOf = (command: keyof typeof KEYS): string =>
  `${Platform.isMacOS ? '⇧⌘' : 'Ctrl+Shift+'}${KEYS[command]}`

/** How long the word of where the chat is stays, in milliseconds. */
const WELCOME_MS = 12_000

export class Chats {
  constructor(
    private readonly plugin: Plugin,
    private readonly vault: string,
  ) {}

  /** The chat to use: one in sight, else any, else a new one in the right dock. */
  async open(): Promise<ChatPane> {
    const { workspace } = this.plugin.app
    const leaves = workspace.getLeavesOfType(CHAT_VIEW)
    const leaf =
      leaves.find(({ view }) => view.containerEl.isShown()) ??
      leaves[0] ??
      (await this.made(workspace.getRightLeaf(false)))
    return this.show(leaf)
  }

  /** The keyboard to the chat, or from it back to the note the person was in. */
  async turn(): Promise<void> {
    const { workspace } = this.plugin.app
    const note = workspace.getMostRecentLeaf()
    const there = workspace.getActiveViewOfType(ChatView)
    if (there !== null && note !== null && note !== there.leaf && there.containerEl.isShown())
      return workspace.setActiveLeaf(note, { focus: true })
    ;(await this.open()).focus()
  }

  /** The chat for one who has just turned the plugin on, and how to come to it again. */
  async welcome(): Promise<Notice> {
    await this.open()
    return new Notice(
      `Localix Code is in the right sidebar. Open it with ${keyOf('open')} or its icon at the top of a note.`,
      WELCOME_MS,
    )
  }

  /** A new chat in a tab among the notes. */
  async openTab(): Promise<ChatPane> {
    return this.show(await this.made(this.plugin.app.workspace.getLeaf('tab')))
  }

  async tell(message: HostMessage): Promise<void> {
    const pane = await this.open()
    pane.tell(message)
    pane.focus()
  }

  async add(parts: readonly DraftPart[]): Promise<void> {
    ;(await this.open()).insert(parts)
  }

  /** A note, a folder, or the lines selected in a note, as what a message holds. */
  partOf(file: TFile | TFolder, lines: ReturnType<typeof selectedLines> = null): DraftPart {
    const path = wholePath(this.vault, file.path)
    if (file instanceof TFolder) return { kind: 'ref', ref: { kind: 'folder', path } }
    return lines === null
      ? { kind: 'ref', ref: { kind: 'file', path, lines: null } }
      : { kind: 'ref', ref: { kind: 'selection', path, lines } }
  }

  private async made(leaf: WorkspaceLeaf | null): Promise<WorkspaceLeaf> {
    if (leaf === null) throw new Error('Obsidian gave the chat no place')
    await leaf.setViewState({ type: CHAT_VIEW, active: true })
    return leaf
  }

  private async show(leaf: WorkspaceLeaf): Promise<ChatPane> {
    // A leaf Obsidian has not needed yet holds a stand-in for its view.
    await leaf.loadIfDeferred()
    await this.plugin.app.workspace.revealLeaf(leaf)
    if (!(leaf.view instanceof ChatView)) throw new Error('the leaf holds no chat')
    return leaf.view.chat()
  }
}

/** Does `work`; its failure goes to `failed`. */
type Run = (work: Promise<unknown>) => void

export function registerCommands(plugin: Plugin, chats: Chats, run: Run): void {
  const command = (id: string, name: string, work: () => Promise<unknown>): void =>
    void plugin.addCommand({ id, name, callback: () => run(work()) })
  plugin.addCommand({
    id: 'open',
    name: 'Open chat',
    hotkeys: hotkeys(KEYS.open),
    callback: () => run(chats.turn()),
  })
  command('new', 'New session', () => chats.tell({ type: 'route', route: { kind: 'home' } }))
  command('open-tab', 'Open chat in a new tab', async () => (await chats.openTab()).focus())
  command('history', 'Session history', () => chats.tell({ type: 'show', screen: 'history' }))
  command('settings', 'Chat settings', () => chats.tell({ type: 'show', screen: 'settings' }))
  plugin.addCommand({
    id: 'add',
    name: 'Add note or selection to chat',
    hotkeys: hotkeys(KEYS.add),
    editorCallback: (editor, { file }: MarkdownFileInfo) => {
      if (file !== null) run(chats.add([chats.partOf(file, selectedLines(editor))]))
    },
  })
  plugin.addRibbonIcon(CHAT_ICON, 'Open Localix Code', () =>
    run(chats.open().then((pane) => pane.focus())),
  )
  registerButtons(plugin, chats, run)
  registerMenus(plugin, chats, run)
}

/** The chat's button at the top of every note: Obsidian hides its ribbon until it is asked for. */
function registerButtons(plugin: Plugin, chats: Chats, run: Run): void {
  const { workspace } = plugin.app
  const buttons = new Map<MarkdownView, HTMLElement>()
  const put = (): void => {
    const open = new Set<MarkdownView>()
    workspace.iterateAllLeaves(({ view }) => {
      if (!(view instanceof MarkdownView)) return
      open.add(view)
      if (buttons.has(view)) return
      const title = `Open Localix Code (${keyOf('open')})`
      buttons.set(
        view,
        view.addAction(CHAT_ICON, title, () => run(chats.open().then((pane) => pane.focus()))),
      )
    })
    for (const view of buttons.keys()) if (!open.has(view)) buttons.delete(view)
  }
  workspace.onLayoutReady(put)
  plugin.registerEvent(workspace.on('layout-change', put))
  plugin.register(() => {
    for (const button of buttons.values()) button.remove()
  })
}

function registerMenus(plugin: Plugin, chats: Chats, run: Run): void {
  const { workspace } = plugin.app
  plugin.registerEvent(
    workspace.on('editor-menu', (menu, editor, { file }) => {
      if (file === null) return
      menu.addItem((item) =>
        item
          .setTitle('Add to chat')
          .setIcon(CHAT_ICON)
          .setSection('action')
          .onClick(() => run(chats.add([chats.partOf(file, selectedLines(editor))]))),
      )
    }),
  )
  plugin.registerEvent(
    workspace.on('file-menu', (menu, file, source) => {
      // The editor's own menu asks for the file's items too, and has this one already.
      if (source === 'editor-menu' || !(file instanceof TFile || file instanceof TFolder)) return
      menu.addItem((item) =>
        item
          .setTitle('Add to chat')
          .setIcon(CHAT_ICON)
          .setSection('action')
          .onClick(() => run(chats.add([chats.partOf(file)]))),
      )
    }),
  )
}
