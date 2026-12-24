/**
 * The note the person is in, as the chat's implicit context: the file of the most recent tab among
 * the notes and the lines selected in it, settled (`EditorSettle`) and told to every chat. Going
 * to the chat does not take it away: with a chat's own tab in front, the last file still in sight
 * stands. What the person has not saved is read from the editor (`linesOf`).
 */
import type { ActiveEditor, Lines } from '@localix-code/contracts'
import { EditorSettle, selectionLines } from '@localix-code/runtime'
import type { App, Editor, TFile, WorkspaceLeaf } from 'obsidian'
import { FileView, MarkdownView } from 'obsidian'

import { wholePath } from './vault-paths.ts'

/** A file's language, as the chat names one. */
const languageOf = (file: TFile): string => (file.extension === 'md' ? 'markdown' : file.extension)

/** The lines selected in `editor`; null for a cursor alone. */
export function selectedLines(
  editor: Pick<Editor, 'getCursor' | 'somethingSelected'>,
): Lines | null {
  if (!editor.somethingSelected()) return null
  const [from, to] = [editor.getCursor('from'), editor.getCursor('to')]
  return selectionLines(
    { line: from.line, character: from.ch },
    { line: to.line, character: to.ch },
  )
}

export class NoteTracker {
  private readonly settle: EditorSettle
  private readonly heard = new Set<(note: ActiveEditor | null) => void>()

  constructor(
    private readonly app: App,
    private readonly vault: string,
  ) {
    this.settle = new EditorSettle((note) => {
      for (const hear of this.heard) hear(note)
    })
  }

  /** Something moved: the tab in front, or a selection. */
  readonly changed = (): void => this.settle.changed(() => this.read())

  now(): ActiveEditor | null {
    return this.settle.current() ?? this.read()
  }

  onChange(hear: (note: ActiveEditor | null) => void): () => void {
    this.heard.add(hear)
    return () => this.heard.delete(hear)
  }

  dispose(): void {
    this.settle.dispose()
  }

  /** The tab of the file the person is in. */
  leaf(): WorkspaceLeaf | null {
    const { workspace } = this.app
    const recent = workspace.getMostRecentLeaf()
    if (recent?.view instanceof FileView) return recent
    const last = this.settle.current()?.path
    return (
      this.fileLeaves().find(
        ({ view }) => this.pathOf(view.file) === last && view.containerEl.isShown(),
      )?.leaf ?? null
    )
  }

  /** The editor `path` is open in; null when none holds it. */
  editorOf(path: string): Editor | null {
    const open = this.fileLeaves().find(({ view }) => this.pathOf(view.file) === path)
    return open?.view instanceof MarkdownView ? open.view.editor : null
  }

  private fileLeaves(): { readonly leaf: WorkspaceLeaf; readonly view: FileView }[] {
    const found: { leaf: WorkspaceLeaf; view: FileView }[] = []
    this.app.workspace.iterateAllLeaves((leaf) => {
      if (leaf.view instanceof FileView) found.push({ leaf, view: leaf.view })
    })
    return found
  }

  private pathOf(file: TFile | null): string | null {
    return file === null ? null : wholePath(this.vault, file.path)
  }

  private read(): ActiveEditor | null {
    const view = this.leaf()?.view
    if (!(view instanceof FileView) || view.file === null) return null
    return {
      path: wholePath(this.vault, view.file.path),
      label: view.file.extension === 'md' ? view.file.basename : view.file.name,
      language: languageOf(view.file),
      selection: view instanceof MarkdownView ? selectedLines(view.editor) : null,
    }
  }
}
