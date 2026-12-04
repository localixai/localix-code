/**
 * This window's tabs as the `window` tool lists them: each file open in an editor (`f1`) and each
 * terminal (`t1`), under keys kept while the thing lives, with whether it is in sight and what it
 * holds. A file is known by its address, so the same file in two groups is one tab.
 */
import * as vscode from 'vscode'

import type { WindowTab } from '@localix-code/runtime'
import { relativePath } from '../workspace-path.ts'
import { Keys } from './window-parts.ts'

/** A file tab: the address of its file, and the editor tabs that show it. */
interface FileTab {
  readonly uri: vscode.Uri
  readonly tabs: readonly vscode.Tab[]
}

export class WindowTabs {
  private readonly files = new Keys<string>('f')
  private readonly terminals = new Keys<vscode.Terminal>('t')

  /** Every tab, files first, each listed once. */
  list(): readonly WindowTab[] {
    const files = this.fileTabs().map(({ uri, tabs }) => ({
      key: this.files.of(uri.toString()),
      kind: 'file',
      shown: tabs.some((tab) => tab.isActive),
      detail: relativePath(uri.fsPath),
    }))
    const living = vscode.window.terminals
    this.terminals.keep(living)
    const terminals = living.map((terminal) => ({
      key: this.terminals.of(terminal),
      kind: 'terminal',
      shown: terminal === vscode.window.activeTerminal,
      detail: terminal.name,
    }))
    return [...files, ...terminals]
  }

  /** The key a file has, given now if it has none. */
  fileKey(uri: vscode.Uri): string {
    return this.files.of(uri.toString())
  }

  terminalKey(terminal: vscode.Terminal): string {
    return this.terminals.of(terminal)
  }

  /** The file tab of `key`, or null. */
  file(key: string): FileTab | null {
    const open = this.fileTabs()
    const found = this.files.find(
      key,
      open.map(({ uri }) => uri.toString()),
    )
    return open.find(({ uri }) => uri.toString() === found) ?? null
  }

  terminal(key: string): vscode.Terminal | null {
    return this.terminals.find(key, vscode.window.terminals)
  }

  private fileTabs(): readonly FileTab[] {
    const byFile = new Map<string, FileTab>()
    for (const tab of vscode.window.tabGroups.all.flatMap((group) => group.tabs)) {
      if (!(tab.input instanceof vscode.TabInputText)) continue
      const uri = tab.input.uri
      const had = byFile.get(uri.toString())
      byFile.set(uri.toString(), { uri, tabs: [...(had?.tabs ?? []), tab] })
    }
    this.files.keep([...byFile.keys()])
    return [...byFile.values()]
  }
}
