/**
 * The workspace's counts the start page shows, kept current by events: the problems (errors and
 * warnings of files inside the workspace folders, recounted 300 ms after diagnostics settle, one
 * replaced timeout) and the files git sees changed (working tree, index, untracked; distinct
 * paths across every repository, recounted on each repository's change and when one opens or
 * closes), with the first repository's branch, commit and commits to push and pull for the
 * chips over the composer. A `workspace` event goes out only when something it carries changed.
 */
import type { WorkspaceView } from '@localix-code/contracts'
import * as vscode from 'vscode'

import type { Log } from '@localix-code/runtime'
import type { Counts } from '../workspace-info.ts'
import {
  countChanges,
  countProblems,
  NO_COUNTS,
  readGit,
  readWorkspace,
} from '../workspace-info.ts'
import type { GitApi, GitRepository } from './git-api.ts'
import { gitApi } from './git-api.ts'

const DIAGNOSTICS_SETTLE_MS = 300

function readProblems(): Counts['problems'] {
  const roots = (vscode.workspace.workspaceFolders ?? [])
    .filter((folder) => folder.uri.scheme === 'file')
    .map((folder) => folder.uri.fsPath)
  const files = vscode.languages.getDiagnostics().map(([uri, list]) => ({
    path: uri.fsPath,
    errors: list.filter((entry) => entry.severity === vscode.DiagnosticSeverity.Error).length,
    warnings: list.filter((entry) => entry.severity === vscode.DiagnosticSeverity.Warning).length,
  }))
  return countProblems(files, roots)
}

function changedPaths(repo: GitRepository): readonly string[] {
  const { workingTreeChanges, indexChanges, untrackedChanges = [] } = repo.state
  return [...workingTreeChanges, ...indexChanges, ...untrackedChanges].map(
    (change) => change.uri.fsPath,
  )
}

export class WorkspaceWatch implements vscode.Disposable {
  private counts: Counts = NO_COUNTS
  private sent: string | null = null
  private pending: ReturnType<typeof setTimeout> | undefined
  private readonly repos = new Map<GitRepository, vscode.Disposable>()
  private readonly disposables: vscode.Disposable[] = []
  private api: GitApi | null = null

  constructor(
    private readonly send: (workspace: WorkspaceView) => void,
    private readonly log: Log,
  ) {}

  start(): void {
    this.disposables.push(
      vscode.languages.onDidChangeDiagnostics(() => this.settleProblems()),
      vscode.workspace.onDidChangeWorkspaceFolders(() => this.recountProblems()),
    )
    this.counts = { ...this.counts, problems: readProblems() }
    this.publish()
    void gitApi(this.log).then((api) => this.watchGit(api))
  }

  dispose(): void {
    clearTimeout(this.pending)
    for (const disposable of [...this.disposables, ...this.repos.values()]) disposable.dispose()
    this.repos.clear()
  }

  private settleProblems(): void {
    clearTimeout(this.pending)
    this.pending = setTimeout(() => this.recountProblems(), DIAGNOSTICS_SETTLE_MS)
  }

  private recountProblems(): void {
    this.counts = { ...this.counts, problems: readProblems() }
    this.publish()
  }

  private watchGit(api: GitApi | null): void {
    if (api === null) return
    this.api = api
    for (const repo of api.repositories) this.watchRepo(repo)
    if (api.onDidOpenRepository !== undefined) {
      this.disposables.push(api.onDidOpenRepository((repo) => this.watchRepo(repo)))
    }
    if (api.onDidCloseRepository !== undefined) {
      this.disposables.push(
        api.onDidCloseRepository((repo) => {
          this.repos.get(repo)?.dispose()
          this.repos.delete(repo)
          this.recountChanges()
        }),
      )
    }
    this.recountChanges()
  }

  private watchRepo(repo: GitRepository): void {
    if (this.repos.has(repo)) return
    const changed = repo.state.onDidChange
    this.repos.set(
      repo,
      changed?.(() => this.recountChanges()) ?? new vscode.Disposable(() => undefined),
    )
    this.recountChanges()
  }

  private recountChanges(): void {
    const repos = this.api?.repositories ?? []
    // The chips say the first repository's Git: the one a single-folder workspace has.
    this.counts = {
      ...this.counts,
      changes: countChanges(repos.map(changedPaths)),
      git: readGit(repos[0] === undefined ? null : (repos[0].state.HEAD ?? { name: '' })),
    }
    this.publish()
  }

  /** The workspace as it is now. */
  current(): WorkspaceView {
    return readWorkspace(vscode.workspace.workspaceFolders, this.counts)
  }

  /** Sends the workspace when anything in it changed since the last one sent. */
  publish(): void {
    const workspace = readWorkspace(vscode.workspace.workspaceFolders, this.counts)
    const key = JSON.stringify(workspace)
    if (key === this.sent) return
    this.sent = key
    this.send(workspace)
  }
}
