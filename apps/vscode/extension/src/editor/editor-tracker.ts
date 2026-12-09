/**
 * The focused text editor as implicit context: its file, language and selection, settled by
 * `EditorSettle` and posted to every ready page as `editor`; a page that comes up gets the
 * current one; with the chat's setting Offer the Open File as Context off (localixd keeps it for
 * every client) they are told none is. It also keeps the
 * files the person had active this run, newest first, for the `@` list's recent files.
 */
import { basename } from 'node:path'

import type { ActiveEditor, HostMessage } from '@localix-code/contracts'
import * as vscode from 'vscode'

import { selectionLines } from '../commands/selection.ts'
import { EditorSettle, pushRecent } from './debounce.ts'

function activeEditorOf(editor: vscode.TextEditor | undefined): ActiveEditor | null {
  if (editor === undefined || editor.document.uri.scheme !== 'file') return null
  const path = editor.document.uri.fsPath
  const { selection } = editor
  return {
    path,
    label: basename(path),
    language: editor.document.languageId,
    selection: selection.isEmpty ? null : selectionLines(selection.start, selection.end),
  }
}

export class EditorTracker {
  private readonly settle: EditorSettle
  private recentPaths: string[] = []
  /** The chat's `implicitContext`, as localixd keeps it: off, pages are told no editor is focused. */
  private enabled = true

  constructor(private readonly broadcast: (message: HostMessage) => void) {
    this.settle = new EditorSettle((editor) => {
      if (editor !== null) this.recentPaths = pushRecent(this.recentPaths, editor.path)
      if (this.enabled) this.broadcast({ type: 'editor', editor })
    })
  }

  setEnabled(enabled: boolean): void {
    if (enabled === this.enabled) return
    this.enabled = enabled
    this.broadcast(this.message())
  }

  register(): vscode.Disposable[] {
    const changed = (): void => this.settle.changed(() => this.read())
    const first = activeEditorOf(vscode.window.activeTextEditor)
    this.settle.seed(first)
    if (first !== null) this.recentPaths = [first.path]
    return [
      vscode.window.onDidChangeActiveTextEditor(changed),
      vscode.window.onDidChangeTextEditorSelection((event) => {
        if (activeEditorOf(event.textEditor)?.path === this.read()?.path) changed()
      }),
      new vscode.Disposable(() => this.settle.dispose()),
    ]
  }

  /**
   * The active text editor; when focus moved to a chat in an editor tab (no text editor is
   * active then), the last one while it is still on screen, so the context does not vanish just
   * as the person types.
   */
  private read(): ActiveEditor | null {
    const active = vscode.window.activeTextEditor
    if (active !== undefined) return activeEditorOf(active)
    const last = this.settle.current()
    const visible = vscode.window.visibleTextEditors.find(
      (editor) =>
        editor.document.uri.scheme === 'file' && editor.document.uri.fsPath === last?.path,
    )
    return activeEditorOf(visible)
  }

  /** What a page that just came up is told. */
  message(): HostMessage {
    return { type: 'editor', editor: this.enabled ? this.settle.current() : null }
  }

  recent(): readonly string[] {
    return this.recentPaths
  }
}
