/**
 * The project as the editor's side reaches it, all through localixd: its files (refused, and said
 * in words, outside the workspace's and the chats' folders), its Git, its folders watched, and the
 * editor's features built over them; and the start page's counts kept current by what localixd
 * reports.
 */
import type { HostEvent } from '@localix-code/core'
import type { HostNotes, Request } from '@localix-code/runtime'
import * as vscode from 'vscode'

import { WorkspaceWatch } from '../context/workspace-watch.ts'
import type { EditorFeatures, FeaturePorts } from '../editor-features.ts'
import { editorFeatures } from '../editor-features.ts'
import type { SafeLog } from '../safe-log.ts'
import { workspaceFolders } from '../workspace-path.ts'
import { ProjectFiles } from './project-files.ts'
import { ProjectGit } from './project-git.ts'
import { ProjectWatch } from '@localix-code/runtime'

/** The editor's features over the project's files and Git, and the folders' watch. */
export function projectEditor(deps: {
  readonly request: Request
  readonly notes: HostNotes
  readonly log: SafeLog
  readonly broadcast: FeaturePorts['broadcast']
  readonly answer: FeaturePorts['answer']
}): { readonly features: EditorFeatures; readonly project: ProjectWatch } {
  const { request, notes, log } = deps
  const late: { sessions: () => readonly string[] } = { sessions: () => [] }
  const roots = (): readonly string[] => [...workspaceFolders(), ...late.sessions()]
  const files = new ProjectFiles(request, roots, (text) => {
    log.warn(text)
    void vscode.window.showWarningMessage(text)
  })
  const features = editorFeatures({
    files,
    git: new ProjectGit(request, workspaceFolders),
    folders: workspaceFolders,
    log,
    broadcast: deps.broadcast,
    answer: deps.answer,
  })
  late.sessions = () => features.decorations.viewState().sessions.map((session) => session.cwd)
  return { features, project: new ProjectWatch(request, notes, workspaceFolders, log) }
}

/**
 * The workspace's counts and its folders followed through localixd: a change it reports reaches
 * the links' cache and the Git counts; a connection, or a change of folders, watches the folders
 * again and reads the counts anew.
 */
export function followProject(parts: {
  readonly context: vscode.ExtensionContext
  readonly feed: (event: HostEvent) => void
  readonly log: SafeLog
  readonly project: ProjectWatch
  readonly features: EditorFeatures
  readonly notes: HostNotes
}): WorkspaceWatch {
  const { context, feed, log, project, features, notes } = parts
  const watch = new WorkspaceWatch(
    (workspace) => feed({ kind: 'workspace', workspace }),
    () => features.git.counts(),
    log,
  )
  const stopChanged = project.onChanged((note) => {
    features.links.changed(note)
    watch.recountChanges()
  })
  const stopConnected = notes.onConnected(() => watch.recountChanges())
  context.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      watch.publish()
      void project.follow().then(() => watch.recountChanges())
    }),
    watch,
    { dispose: () => (stopChanged(), stopConnected(), project.dispose()) },
  )
  watch.start()
  return watch
}
