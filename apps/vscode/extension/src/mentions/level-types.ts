/**
 * What every level of the `@` list shares: the sources it reads, the query it answers (its
 * scope, the text typed, a token a newer query cancels) and its answer (rows, the crumbs that
 * lead to it, whether a slow source was left out).
 */
import type { ProjectFiles } from '../project/project-files.ts'
import type { Crumb, Suggestion, ViewState } from '@localix-code/contracts'
import type * as vscode from 'vscode'

import type { ProjectGit } from '../project/project-git.ts'
import type { TerminalCapture } from '../context/terminal-capture.ts'
import type { GitHub } from '../github/github-api.ts'
import type { Log, Scope } from '@localix-code/runtime'

export interface MentionSources {
  readonly git: ProjectGit
  /** The workspace folders' files, through localixd. */
  readonly files: ProjectFiles
  readonly terminals: TerminalCapture
  /** Files the person had active this run, most recent first. */
  readonly recent: () => readonly string[]
  /** The host's copy of the view state: the chats. */
  readonly state: () => ViewState
  readonly github: GitHub
  readonly log: Log
}

export interface Found {
  readonly results: readonly Suggestion[]
  readonly crumbs: readonly Crumb[]
  readonly partial: boolean
}

export interface LevelQuery<S extends Scope = Scope> {
  readonly scope: S
  readonly text: string
  readonly sources: MentionSources
  readonly token: vscode.CancellationToken
}

export type Levels = {
  readonly [K in Scope['level']]: (
    query: LevelQuery<Extract<Scope, { readonly level: K }>>,
  ) => Promise<Found>
}
