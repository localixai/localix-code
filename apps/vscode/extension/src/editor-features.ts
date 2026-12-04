/**
 * The editor's side of the chat, built once and wired by the host: captured terminals, git, the
 * implicit editor, the `@` queries and the context picker's search, the link resolver, the
 * changed-file marks and the light bulb's actions. Each owns its listeners, returned to dispose.
 */
import type { HostMessage, SettingsView, ViewId } from '@localix-code/contracts'
import type * as vscode from 'vscode'

import { LocalixCodeActions } from './commands/code-actions.ts'
import { Git } from './context/git.ts'
import { contextReaders } from './context/readers.ts'
import type { ContextReaders } from '@localix-code/runtime'
import { TerminalCapture } from './context/terminal-capture.ts'
import type { Log } from '@localix-code/runtime'
import { ChangedDecorations } from './decorations/changed-decorations.ts'
import { EditorTracker } from './editor/editor-tracker.ts'
import { GitHub } from './github/github-api.ts'
import { LinkResolver } from './links/link-resolver.ts'
import type { MentionSources } from './mentions/level-types.ts'
import { findMentions } from './mentions/find-mentions.ts'
import type { Search } from './mentions/queries.ts'
import { MentionQueries } from './mentions/queries.ts'

export interface FeaturePorts {
  readonly log: Log
  /** To every page that is up. */
  readonly broadcast: (message: HostMessage) => void
  /** To one page, waiting for it to be up. */
  readonly answer: (view: ViewId, message: HostMessage) => void
}

export interface EditorFeatures {
  readonly git: Git
  readonly terminals: TerminalCapture
  readonly editor: EditorTracker
  readonly queries: MentionQueries
  readonly search: Search
  readonly links: LinkResolver
  readonly readers: ContextReaders
  readonly decorations: ChangedDecorations
  settings(settings: SettingsView): void
  readonly disposables: readonly vscode.Disposable[]
}

export function editorFeatures(ports: FeaturePorts): EditorFeatures {
  const { log } = ports
  const terminals = new TerminalCapture(log)
  const git = new Git(log)
  const editor = new EditorTracker(ports.broadcast)
  const links = new LinkResolver(log)
  const decorations = new ChangedDecorations()
  const github = new GitHub(log)
  const sources: MentionSources = {
    git,
    terminals,
    recent: () => editor.recent(),
    state: () => decorations.viewState(),
    github,
    log,
  }
  return {
    git,
    terminals,
    editor,
    queries: MentionQueries.of(sources, ports.answer),
    search: (text, scope, token) => findMentions(text, scope, sources, token),
    links,
    readers: contextReaders({ git, terminals, github, log }),
    decorations,
    settings: (settings) => editor.setEnabled(settings.implicitContext),
    disposables: [
      ...terminals.register(),
      ...editor.register(),
      links.register(),
      ...decorations.register(),
      new LocalixCodeActions().register(),
    ],
  }
}
