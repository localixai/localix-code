/**
 * What a press in the chat shows in Obsidian: a file of the vault in a tab among the notes, at its
 * line (the tab it is open in, else the one in front, or a new one when asked beside); a folder of
 * the vault in the file list. What lies outside the vault, or in a folder Obsidian keeps no track
 * of, or is of a kind Obsidian has no view for, is shown in the system's file manager and never
 * opened: its path is the agent's word, and opening a program would run it.
 */
import type { Lines } from '@localix-code/contracts'
import { shell } from 'electron'
import type { App, TAbstractFile, WorkspaceLeaf } from 'obsidian'
import { FileView, TFile } from 'obsidian'

import { insidePath, wholePath } from './vault-paths.ts'

/** The file list of Obsidian's own, by the part of it used; it may be turned off. */
interface FileList {
  readonly instance?: { readonly revealInFolder?: (file: TAbstractFile) => void }
}
interface WithPlugins {
  readonly internalPlugins?: { readonly getEnabledPluginById?: (id: string) => unknown }
}

/** Which view an extension has, by the part of Obsidian's own table used; it is not in its API. */
interface WithViews {
  readonly viewRegistry?: { getTypeByExtension?(extension: string): string | undefined }
}

export class Reveal {
  constructor(
    private readonly app: App,
    private readonly vault: string,
  ) {}

  /** Opens `path`; the tab it is in, or null when it was shown outside Obsidian. */
  async file(
    path: string,
    lines: Lines | null,
    { beside, focus }: { readonly beside: boolean; readonly focus: boolean },
  ): Promise<WorkspaceLeaf | null> {
    const file = this.find(path)
    if (!(file instanceof TFile) || !this.hasView(file)) {
      this.outside(file === null ? path : wholePath(this.vault, file.path))
      return null
    }
    const leaf = beside ? this.app.workspace.getLeaf('split') : this.leafFor(file)
    const at = lines === null ? {} : { eState: { line: lines.start - 1 } }
    await leaf.openFile(file, { active: focus, ...at })
    await this.app.workspace.revealLeaf(leaf)
    return leaf
  }

  /** Shows a file or a folder where files are listed. */
  place(path: string): void {
    const found = this.find(path)
    const list = this.fileList()
    if (found === null || list === null) this.outside(path)
    else list(found)
  }

  /** What `path` is in the vault; null outside it. */
  find(path: string): TAbstractFile | null {
    const inside = insidePath(this.vault, path)
    return inside === null
      ? null
      : this.app.vault.getAbstractFileByPath(inside === '' ? '/' : inside)
  }

  /** Whether Obsidian shows the file itself: one it has no view for it hands to the system's app
   *  for it. An Obsidian that does not say is taken to. */
  private hasView({ extension }: TFile): boolean {
    const views = (this.app as WithViews).viewRegistry
    return views?.getTypeByExtension === undefined || !!views.getTypeByExtension(extension)
  }

  private outside(path: string): void {
    shell.showItemInFolder(path)
  }

  private leafFor(file: TFile): WorkspaceLeaf {
    let open: WorkspaceLeaf | null = null
    this.app.workspace.iterateRootLeaves((leaf) => {
      if (leaf.view instanceof FileView && leaf.view.file === file) open ??= leaf
    })
    const recent = this.app.workspace.getMostRecentLeaf()
    // A chat's own tab is not written over by the note it named.
    const reuse = recent?.view instanceof FileView || recent?.view.getViewType() === 'empty'
    return open ?? this.app.workspace.getLeaf(reuse ? false : 'tab')
  }

  private fileList(): ((file: TAbstractFile) => void) | null {
    const plugin = (this.app as WithPlugins).internalPlugins?.getEnabledPluginById?.(
      'file-explorer',
    )
    const list = plugin as FileList['instance'] | null | undefined
    return list?.revealInFolder === undefined ? null : (file) => list.revealInFolder?.(file)
  }
}
