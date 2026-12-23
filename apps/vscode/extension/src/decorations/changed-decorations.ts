/**
 * Marks in the explorer and on editor tabs for the files the agents changed in the open sessions.
 * The host keeps its own copy of the view state, folding the ops the core posts with the same
 * reducer the pages use (`@localix-code/view`), and tells the editor only about the paths whose
 * mark changed. The same copy answers the native folder picker (`viewState`).
 */
import type { HostMessage, ViewOp, ViewState } from '@localix-code/contracts'
import { applyAll, EMPTY_STATE } from '@localix-code/view'
import * as vscode from 'vscode'

import type { Mark } from './changed-files.ts'
import { changedFiles, changedPaths, marksMayChange } from './changed-files.ts'

type OpsOf = {
  readonly [K in HostMessage['type']]: (
    message: Extract<HostMessage, { readonly type: K }>,
  ) => readonly ViewOp[]
}

const noOps = (): readonly ViewOp[] => []
const OPS_OF: OpsOf = {
  ops: (message) => message.ops,
  route: noOps,
  mentions: noOps,
  insert: noOps,
  focus: noOps,
  editor: noOps,
  sight: noOps,
  tips: noOps,
  attaching: noOps,
  links: noOps,
  icons: noOps,
  launch: noOps,
  picked: noOps,
  show: noOps,
  setup: noOps,
  said: noOps,
}

/** The view ops a host message carries; none for every other message. */
function opsOf(message: HostMessage): readonly ViewOp[] {
  const pick = OPS_OF[message.type] as (message: HostMessage) => readonly ViewOp[]
  return pick(message)
}

export class ChangedDecorations implements vscode.FileDecorationProvider {
  private state = EMPTY_STATE
  private marks: ReadonlyMap<string, Mark> = new Map()
  private readonly changes = new vscode.EventEmitter<vscode.Uri[]>()
  readonly onDidChangeFileDecorations = this.changes.event

  register(): vscode.Disposable[] {
    return [
      vscode.window.registerFileDecorationProvider(this),
      new vscode.Disposable(() => this.changes.dispose()),
    ]
  }

  /** Every message the core posts passes here; only `ops` matter. */
  observe(message: HostMessage): void {
    const ops = opsOf(message)
    if (ops.length === 0) return
    this.state = applyAll(this.state, ops)
    if (!marksMayChange(ops)) return
    const next = changedFiles(this.state)
    const paths = changedPaths(this.marks, next)
    this.marks = next
    if (paths.length > 0) this.changes.fire(paths.map((path) => vscode.Uri.file(path)))
  }

  /** The host's copy of the view state, for what reads it outside a page (the native folder picker). */
  viewState(): ViewState {
    return this.state
  }

  provideFileDecoration(uri: vscode.Uri): vscode.FileDecoration | undefined {
    if (uri.scheme !== 'file') return undefined
    const mark = this.marks.get(uri.fsPath)
    if (mark === undefined) return undefined
    const decoration = new vscode.FileDecoration(
      mark.badge,
      mark.tooltip,
      new vscode.ThemeColor('gitDecoration.modifiedResourceForeground'),
    )
    decoration.propagate = false
    return decoration
  }
}
