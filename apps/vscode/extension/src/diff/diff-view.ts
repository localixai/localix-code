/**
 * The editor's diff view of a tool call's change: both sides are virtual documents on the
 * `localix-diff` scheme, served from the bounded `DiffStore`, so neither can be edited or saved
 * over the real file. The title names the file and what changed it. Several files open together
 * in the multi-file diff editor.
 */
import { basename } from 'node:path'

import type { EffectPorts } from '@localix-code/runtime'
import * as vscode from 'vscode'

import type { DiffSide } from './diff-store.ts'
import { DiffStore, parseSideQuery } from './diff-store.ts'

const DIFF_SCHEME = 'localix-diff'
const CHANGES_COMMAND = 'vscode.changes'

export class DiffView implements vscode.TextDocumentContentProvider {
  private readonly store = new DiffStore()

  /** Registers the scheme; dispose with the extension. */
  register(): vscode.Disposable {
    return vscode.workspace.registerTextDocumentContentProvider(DIFF_SCHEME, this)
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    const side = parseSideQuery(uri.query)
    if (side === null) return ''
    return (
      this.store.get(side.id, side.side) ??
      'This change is no longer kept. Open it again from the chat.'
    )
  }

  async open(path: string, title: string, before: string, after: string): Promise<void> {
    const side = this.sides(path, before, after)
    await vscode.commands.executeCommand(
      'vscode.diff',
      side('before'),
      side('after'),
      `${basename(path)} (${title})`,
      { preview: true },
    )
  }

  /**
   * Several files' changes in the editor's one multi-file diff editor (`vscode.changes`); an
   * editor without it opens the first file's diff instead.
   */
  async openMany(title: string, files: readonly ChangedFile[]): Promise<void> {
    const first = files[0]
    if (first === undefined) return
    const resources = files.map((file) => {
      const side = this.sides(file.path, file.before, file.after)
      return [vscode.Uri.file(file.path), side('before'), side('after')] as const
    })
    const commands = await vscode.commands.getCommands(true)
    if (!commands.includes(CHANGES_COMMAND)) {
      await this.open(first.path, title, first.before, first.after)
      return
    }
    await vscode.commands.executeCommand(CHANGES_COMMAND, title, resources)
  }

  private sides(path: string, before: string, after: string): (name: DiffSide) => vscode.Uri {
    const id = this.store.put(before, after)
    return (name) =>
      vscode.Uri.from({
        scheme: DIFF_SCHEME,
        path: vscode.Uri.file(path).path,
        query: `${id}:${name}`,
      })
  }
}

export interface ChangedFile {
  readonly path: string
  readonly before: string
  readonly after: string
}

/** The editor's diff editors, as the ports that show a change and a turn's changes. */
export function diffPorts(diff: DiffView): Pick<EffectPorts, 'diff' | 'changes'> {
  return {
    diff: (path, title, before, after) => diff.open(path, title, before, after),
    changes: (title, files) => diff.openMany(title, files),
  }
}
