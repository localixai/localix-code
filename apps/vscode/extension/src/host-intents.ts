/**
 * The intents the host answers itself, with the editor (`HOST_HANDLED`). A page's `ready` also
 * tells it the focused editor and the icon theme; a `prompt` or a `session.new` with a first
 * prompt has its chips read and then goes to the core as a `CoreIntent`, in arrival order
 * (`prompt-chain.ts`).
 */
import type { Action, DraftPart, HostMessage, ViewId } from '@localix-code/contracts'
import type { HostEvent } from '@localix-code/core'
import * as vscode from 'vscode'

import { droppedFile } from './attach/dropped-file.ts'
import { pickAttachments } from './attach/pick-files.ts'
import { fixProblemsParts, reviewChangesParts } from './commands/request-parts.ts'
import type { RepoSummary } from './project/project-git.ts'
import { installInTerminal } from './daemon/install/terminal.ts'
import type { ContextReaders } from '@localix-code/runtime'
import { resolveDraft } from '@localix-code/runtime'
import type { Log } from '@localix-code/runtime'
import { codeToFile, codeToTerminal, insertCode } from './editor/code-block.ts'
import { openFile, revealInExplorer } from './editor/open-file.ts'
import { openImage, showRef } from './editor/show-refs.ts'
import type { HostIntents } from '@localix-code/runtime'
import type { LinkResolver } from './links/link-resolver.ts'
import type { ProjectFiles } from './project/project-files.ts'
import type { MentionQueries, Search } from './mentions/queries.ts'
import { pickContext } from './pick/context-picker.ts'
import { promptChain } from '@localix-code/runtime'
import { logFailure } from '@localix-code/runtime'
import type { ChatPages } from './webview/chat-pages.ts'
import type { ViewHub } from './webview/view-hub.ts'

export interface HostIntentDeps {
  readonly feed: (event: HostEvent) => void
  readonly hub: ViewHub
  readonly pages: ChatPages
  readonly log: Log
  readonly openSettings: () => Thenable<unknown>
  readonly showLogs: () => void
  readonly queries: MentionQueries
  readonly search: Search
  readonly links: LinkResolver
  /** The project's files, through localixd. */
  readonly files: ProjectFiles
  readonly readers: ContextReaders
  /** What a page that just came up is told of what is open: the editor and the terminal. */
  readonly editor: () => readonly HostMessage[]
  /** Sends a page that came up the file icon theme. */
  readonly icons: (view: ViewId) => void
  /** Answers a `pick` with the editor's own quick pick. */
  readonly pick: HostIntents['pick']
  /** Installs localixd now: the person pressed Install. */
  readonly install: () => void
  /** The repositories the built-in git sees, for `changes.review`. */
  readonly repositories: () => Promise<readonly RepoSummary[]>
  /** This extension's id, for `show-extension`. */
  readonly extensionId: string
}

/** Does `work`; a failure is logged as that of `what`. */
const tried = (log: Log, what: string, work: Thenable<unknown>) =>
  void Promise.resolve(work).catch(logFailure(log, what))

function daemonActions(deps: HostIntentDeps): Readonly<Record<Action, () => void>> {
  const { feed, log } = deps
  return {
    install: () => deps.install(),
    retry: () => feed({ kind: 'retry' }),
    settings: () => tried(log, 'settings', deps.openSettings()),
    logs: () => deps.showLogs(),
    'install-terminal': () => void installInTerminal(() => feed({ kind: 'retry' })),
    'update-extension': () =>
      tried(
        log,
        'checking for extension updates',
        vscode.commands.executeCommand('workbench.extensions.action.checkForUpdates'),
      ),
    'show-extension': () =>
      tried(
        log,
        'showing the extension',
        vscode.commands.executeCommand('extension.open', deps.extensionId),
      ),
  }
}

function editorIntents(log: Log) {
  return {
    'ref.show': (_view, { ref }) => tried(log, `showing a ${ref.kind}`, showRef(ref)),
    'image.open': (_view, { mime, data, name }) =>
      tried(log, 'opening an image', openImage(mime, data, name)),
    'file.open': (_view, { path, lines, side }) =>
      tried(log, `opening ${path}`, openFile(path, lines, side)),
    'file.reveal': (_view, { path }) => tried(log, `revealing ${path}`, revealInExplorer(path)),
    'code.insert': (_view, { text }) => tried(log, 'inserting code', insertCode(text)),
    'code.file': (_view, { text, language }) =>
      tried(log, 'opening code as a file', codeToFile(text, language)),
    'code.terminal': (_view, { text }) =>
      tried(log, 'typing code into the terminal', codeToTerminal(text)),
  } satisfies Partial<HostIntents>
}

export function hostIntents(deps: HostIntentDeps): HostIntents {
  const { feed, hub, log } = deps
  const actions = daemonActions(deps)
  const chain = promptChain({
    resolve: (parts) => resolveDraft(parts, deps.readers),
    toCore: (view, intent) => feed({ kind: 'intent', view, intent }),
    log,
  })
  const insert = (view: ViewId) => (parts: readonly DraftPart[]) => {
    if (parts.length > 0) hub.postFromHost(view, { type: 'insert', parts })
  }
  return {
    ready: (view) =>
      hub.markReady(view, () => {
        feed({ kind: 'view.opened', view, route: deps.pages.takeOpening(view) })
        for (const message of deps.editor()) hub.postFromHost(view, message)
        deps.icons(view)
      }),
    mentions: (view, intent) => deps.queries.query(view, intent.query, intent.text, intent.scope),
    links: (view, { base, candidates }) =>
      tried(
        log,
        'resolving links',
        deps.links
          .resolve(base, candidates)
          .then((hits) => hub.postFromHost(view, { type: 'links', base, hits })),
      ),
    attach: (view) => tried(log, 'attaching files', pickAttachments(deps.files).then(insert(view))),
    'attach.file': (view, { name, data }) =>
      tried(
        log,
        `attaching ${name}`,
        droppedFile(deps.files, name, data).then((part) => insert(view)([part])),
      ),
    'context.pick': (view) =>
      tried(log, 'picking context', pickContext(deps.search, deps.files, log).then(insert(view))),
    prompt: (view, intent) => chain.prompt(view, intent),
    'session.new': (view, intent) => chain.sessionNew(view, intent),
    ...editorIntents(log),
    copy: (_view, { text }) => tried(log, 'copy', vscode.env.clipboard.writeText(text)),
    'chat.pop': () => void deps.pages.openPanel({ kind: 'home' }),
    pick: deps.pick,
    daemon: (_view, intent) => actions[intent.action](),
    'folder.open': () =>
      tried(log, 'folder.open', vscode.commands.executeCommand('vscode.openFolder')),
    // The editor's own branch picker (a switch, or a new branch) and its Source Control view.
    'branch.pick': () => tried(log, 'branch.pick', vscode.commands.executeCommand('git.checkout')),
    'changes.show': () =>
      tried(log, 'changes.show', vscode.commands.executeCommand('workbench.view.scm')),
    'problems.fix': (view) => {
      insert(view)(fixProblemsParts())
      hub.postFromHost(view, { type: 'focus' })
    },
    'changes.review': (view) =>
      tried(
        log,
        'reviewing changes',
        deps.repositories().then((repos) => {
          insert(view)(reviewChangesParts(repos))
          hub.postFromHost(view, { type: 'focus' })
        }),
      ),
  }
}
