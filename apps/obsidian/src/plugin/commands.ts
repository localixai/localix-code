/**
 * The chat's entries in Obsidian: its commands (no key is taken; the person binds their own), the
 * ribbon, and Add to Chat in a note's and an editor's menus. Each finds the chat in sight, else
 * opens one in the right dock.
 */
import type { DraftPart, HostMessage } from '@localix-code/contracts'
import type { MarkdownFileInfo, Plugin, WorkspaceLeaf } from 'obsidian'
import { TFile, TFolder } from 'obsidian'

import type { ChatPane } from './chat-pane.ts'
import { CHAT_ICON, CHAT_VIEW, ChatView } from './chat-view.ts'
import { selectedLines } from './note-tracker.ts'
import { wholePath } from './vault-paths.ts'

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
  command('open', 'Open chat', async () => (await chats.open()).focus())
  command('new', 'New session', () => chats.tell({ type: 'route', route: { kind: 'home' } }))
  command('open-tab', 'Open chat in a new tab', async () => (await chats.openTab()).focus())
  command('history', 'Session history', () => chats.tell({ type: 'show', screen: 'history' }))
  command('settings', 'Chat settings', () => chats.tell({ type: 'show', screen: 'settings' }))
  plugin.addCommand({
    id: 'add',
    name: 'Add note or selection to chat',
    editorCallback: (editor, { file }: MarkdownFileInfo) => {
      if (file !== null) run(chats.add([chats.partOf(file, selectedLines(editor))]))
    },
  })
  plugin.addRibbonIcon(CHAT_ICON, 'Open Localix Code', () =>
    run(chats.open().then((pane) => pane.focus())),
  )
  registerMenus(plugin, chats, run)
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
