/**
 * The workspace's counts the start page shows, kept current by events: the problems (errors and
 * warnings of files inside the workspace folders, recounted 300 ms after diagnostics settle, one
 * replaced timeout) and the files git sees changed (staged, working tree, untracked; distinct
 * paths across every repository) with the first repository's branch, commit and commits to push
 * and pull for the chips over the composer, read from localixd when it says a folder's files or
 * its Git changed, on each connection and when the folders change. A `workspace` event goes out
 * only when something it carries changed.
 */
import type { WorkspaceView } from '@localix-code/contracts'
import type { Log } from '@localix-code/runtime'
import { describeError } from '@localix-code/runtime'
import * as vscode from 'vscode'

import type { GitCounts } from '../project/project-git.ts'
import { OneAtATime } from './one-at-a-time.ts'
import type { Counts } from '../workspace-info.ts'
import { countProblems, NO_COUNTS, readWorkspace } from '../workspace-info.ts'
import { workspaceFolders } from '../workspace-path.ts'

const DIAGNOSTICS_SETTLE_MS = 300

function readProblems(): Counts['problems'] {
  const files = vscode.languages.getDiagnostics().map(([uri, list]) => ({
    path: uri.fsPath,
    errors: list.filter((entry) => entry.severity === vscode.DiagnosticSeverity.Error).length,
    warnings: list.filter((entry) => entry.severity === vscode.DiagnosticSeverity.Warning).length,
  }))
  return countProblems(files, workspaceFolders())
}

export class WorkspaceWatch implements vscode.Disposable {
  private counts: Counts = NO_COUNTS
  private sent: string | null = null
  private pending: ReturnType<typeof setTimeout> | undefined
  private disposed = false
  /** The Git read asked last: an older one answering later is not taken. */
  private readonly disposables: vscode.Disposable[] = []

  constructor(
    private readonly send: (workspace: WorkspaceView) => void,
    private readonly git: () => Promise<GitCounts>,
    private readonly log: Log,
  ) {}

  start(): void {
    if (this.disposed) return
    this.disposables.push(
      vscode.languages.onDidChangeDiagnostics(() => this.settleProblems()),
      vscode.workspace.onDidChangeWorkspaceFolders(() => this.recountProblems()),
    )
    this.counts = { ...this.counts, problems: readProblems() }
    this.publish()
  }

  dispose(): void {
    this.disposed = true
    this.recount.stop()
    clearTimeout(this.pending)
    this.pending = undefined
    for (const disposable of this.disposables) disposable.dispose()
  }

  /** Reads the Git counts again: localixd said something changed, or a connection was made. */
  recountChanges(): void {
    if (!this.disposed) this.recount.ask()
  }

  private readonly recount = new OneAtATime(() =>
    this.git().then(
      ({ changes, git }) => {
        if (this.disposed) return
        this.counts = { ...this.counts, changes, git, gitKnown: true }
        this.publish()
      },
      (error: unknown) => {
        if (!this.disposed) this.log.debug(`counting the changes: ${describeError(error)}`)
      },
    ),
  )

  private settleProblems(): void {
    if (this.disposed) return
    clearTimeout(this.pending)
    this.pending = setTimeout(() => this.recountProblems(), DIAGNOSTICS_SETTLE_MS)
  }

  private recountProblems(): void {
    if (this.disposed) return
    this.counts = { ...this.counts, problems: readProblems() }
    this.publish()
  }

  /** The workspace as it is now. */
  current(): WorkspaceView {
    return readWorkspace(vscode.workspace.workspaceFolders, this.counts)
  }

  /** Sends the workspace when anything in it changed since the last one sent. */
  publish(): void {
    if (this.disposed) return
    const workspace = readWorkspace(vscode.workspace.workspaceFolders, this.counts)
    const key = JSON.stringify(workspace)
    if (key === this.sent) return
    this.sent = key
    this.send(workspace)
  }
}
