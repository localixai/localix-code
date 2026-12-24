/**
 * The chat as a view of Obsidian: in the right dock or a tab among the notes, named by its chat,
 * its place in the workspace and what it kept given back when Obsidian opens again. The chat
 * itself is a `ChatPane`, made once Obsidian has given the view its state.
 */
import type { ViewStateResult, WorkspaceLeaf } from 'obsidian'
import { ItemView } from 'obsidian'

import type { Place } from '../bridge.ts'
import type { PaneParts } from './chat-pane.ts'
import { ChatPane } from './chat-pane.ts'
import { lightSaved } from './saved.ts'

export const CHAT_VIEW = 'localix-chat'
export const CHAT_ICON = 'localix'

/** What a leaf can do that Obsidian does not write down: draw its title again. */
interface Titled {
  readonly updateHeader?: () => void
}

export class ChatView extends ItemView {
  private pane: ChatPane | null = null
  private kept: unknown = null

  constructor(
    leaf: WorkspaceLeaf,
    private readonly parts: PaneParts,
  ) {
    super(leaf)
    // A chat is a place, not a page of the notes' history.
    this.navigation = false
    this.icon = CHAT_ICON
  }

  override getViewType(): string {
    return CHAT_VIEW
  }

  override getDisplayText(): string {
    return this.pane?.title() || 'Localix Code'
  }

  override getState(): Record<string, unknown> {
    return { saved: lightSaved(this.pane?.saved() ?? this.kept) }
  }

  override async setState(state: unknown, result: ViewStateResult): Promise<void> {
    if (typeof state === 'object' && state !== null && 'saved' in state) this.kept = state.saved
    this.chat()
    await super.setState(state, result)
  }

  /** The chat, made at the first ask: a page drawn before its state came would open on nothing. */
  chat(): ChatPane {
    this.pane ??= new ChatPane(
      this.contentEl,
      this.parts,
      {
        place: () => this.place(),
        changed: () => {
          ;(this.leaf as Titled).updateHeader?.()
          this.app.workspace.requestSaveLayout()
        },
        focused: () => this.app.workspace.setActiveLeaf(this.leaf, { focus: false }),
      },
      this.kept,
    )
    return this.pane
  }

  /** The theme or the layout changed. */
  dress(): void {
    this.pane?.dress()
    this.clearStatus()
  }

  override onResize(): void {
    this.clearStatus()
  }

  protected override async onClose(): Promise<void> {
    const { pane } = this
    this.pane = null
    await pane?.dispose()
  }

  /** Obsidian's status bar floats over the window's corner: the chat ends above it. */
  private clearStatus(): void {
    const bar = this.contentEl.doc.querySelector('.status-bar')?.getBoundingClientRect()
    const own = this.containerEl.getBoundingClientRect()
    const over = bar !== undefined && bar.height > 0 && bar.left < own.right && bar.right > own.left
    const covered = over ? Math.max(0, own.bottom - bar.top) : 0
    this.contentEl.style.setProperty('--localix-covered', `${covered}px`)
  }

  private place(): Place {
    const { leftSplit, rightSplit } = this.app.workspace
    const root = this.leaf.getRoot()
    return root === leftSplit || root === rightSplit ? 'sidebar' : 'editor'
  }
}
