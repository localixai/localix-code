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
import type { RepoSummary } from './context/git.ts'
import { installInTerminal } from './daemon/install/terminal.ts'
import type { ContextReaders } from '@localix-code/runtime'
import { resolveDraft } from '@localix-code/runtime'
import type { Log } from '@localix-code/runtime'
import { codeToFile, codeToTerminal, insertCode } from './editor/code-block.ts'
import { openFile, revealInExplorer } from './editor/open-file.ts'
import { openImage, showRef, showText } from './editor/show-refs.ts'
import type { HostIntents } from '@localix-code/runtime'
import type { LinkResolver } from './links/link-resolver.ts'
import type { MentionQueries, Search } from './mentions/queries.ts'
import { pickContext } from './pick/context-picker.ts'
import { promptChain } from '@localix-code/runtime'
import { logFailure } from '@localix-code/runtime'
import type { ChatPages } from './webview/chat-pages.ts'
import type { ViewHub } from './webview/view-hub.ts'
import { runSignIn } from './sign-in-terminal.ts'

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
  readonly readers: ContextReaders
  /** What a page that came up is told about the focused editor. */
  readonly editor: () => HostMessage
  /** Sends a page that came up the file icon theme. */
  readonly icons: (view: ViewId) => void
  /** Answers a `pick` with the editor's own quick pick. */
  readonly pick: HostIntents['pick']
  /** Installs localixd now: the person pressed Install. */
  readonly install: () => void
  /** Stars or unstars a model in `localix.favoriteModels`. */
  readonly favorite: (value: string, on: boolean) => void
  /** The repositories the built-in git sees, for `changes.review`. */
  readonly repositories: () => Promise<readonly RepoSummary[]>
  /** This extension's id, for `show-extension`. */
  readonly extensionId: string
}

function daemonActions(deps: HostIntentDeps): Readonly<Record<Action, () => void>> {
  const { feed, log } = deps
  return {
    install: () => deps.install(),
    retry: () => feed({ kind: 'retry' }),
    settings: () => void Promise.resolve(deps.openSettings()).catch(logFailure(log, 'settings')),
    logs: () => deps.showLogs(),
    'install-terminal': () => void installInTerminal(() => feed({ kind: 'retry' })),
    'update-extension': () =>
      void Promise.resolve(
        vscode.commands.executeCommand('workbench.extensions.action.checkForUpdates'),
      ).catch(logFailure(log, 'checking for extension updates')),
    'show-extension': () =>
      void Promise.resolve(
        vscode.commands.executeCommand('extension.open', deps.extensionId),
      ).catch(logFailure(log, 'showing the extension')),
  }
}

function editorIntents(
  log: Log,
): Pick<
  HostIntents,
  | 'file.open'
  | 'file.reveal'
  | 'ref.show'
  | 'image.open'
  | 'text.show'
  | 'code.insert'
  | 'code.file'
  | 'code.terminal'
> {
  return {
    'ref.show': (_view, intent) =>
      void Promise.resolve(showRef(intent.ref)).catch(
        logFailure(log, `showing a ${intent.ref.kind}`),
      ),
    'image.open': (_view, intent) =>
      void openImage(intent.mime, intent.data, intent.name).catch(
        logFailure(log, 'opening an image'),
      ),
    'text.show': (_view, intent) =>
      void showText(intent.title, intent.text).catch(logFailure(log, `showing ${intent.title}`)),
    'file.open': (_view, intent) =>
      void openFile(intent.path, intent.lines, intent.side).catch(
        logFailure(log, `opening ${intent.path}`),
      ),
    'file.reveal': (_view, intent) =>
      void revealInExplorer(intent.path).catch(logFailure(log, `revealing ${intent.path}`)),
    'code.insert': (_view, intent) =>
      void insertCode(intent.text).catch(logFailure(log, 'inserting code')),
    'code.file': (_view, intent) =>
      void codeToFile(intent.text, intent.language).catch(
        logFailure(log, 'opening code as a file'),
      ),
    'code.terminal': (_view, intent) => codeToTerminal(intent.text),
  }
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
        hub.postFromHost(view, deps.editor())
        deps.icons(view)
      }),
    mentions: (view, intent) => deps.queries.query(view, intent.query, intent.text, intent.scope),
    links: (view, intent) =>
      void deps.links
        .resolve(intent.base, intent.candidates)
        .then((hits) => hub.postFromHost(view, { type: 'links', base: intent.base, hits }))
        .catch(logFailure(log, 'resolving links')),
    attach: (view) =>
      void pickAttachments().then(insert(view)).catch(logFailure(log, 'attaching files')),
    'attach.file': (view, intent) =>
      void droppedFile(intent.name, intent.data)
        .then((part) => insert(view)([part]))
        .catch(logFailure(log, `attaching ${intent.name}`)),
    'context.pick': (view) =>
      void pickContext(deps.search, log)
        .then(insert(view))
        .catch(logFailure(log, 'picking context')),
    prompt: (view, intent) => chain.prompt(view, intent),
    'session.new': (view, intent) => chain.sessionNew(view, intent),
    ...editorIntents(log),
    copy: (_view, intent) =>
      void Promise.resolve(vscode.env.clipboard.writeText(intent.text)).catch(
        logFailure(log, 'copy'),
      ),
    'session.pop': (_view, intent) =>
      void deps.pages.openPanel({ kind: 'session', session: intent.id }),
    'chat.pop': () => void deps.pages.openPanel({ kind: 'home' }),
    pick: deps.pick,
    'agent.signin.run': (view, intent) =>
      runSignIn(intent.id, intent.command, () =>
        feed({ kind: 'intent', view, intent: { type: 'agents.catalog' } }),
      ),
    'model.favorite': (_view, intent) => deps.favorite(intent.value, intent.on),
    // Removed from the contracts next; nothing uses it.
    daemon: (_view, intent) => actions[intent.action](),
    'folder.open': () =>
      void Promise.resolve(vscode.commands.executeCommand('vscode.openFolder')).catch(
        logFailure(log, 'folder.open'),
      ),
    // The editor's own branch picker (a switch, or a new branch) and its Source Control view.
    'branch.pick': () =>
      void Promise.resolve(vscode.commands.executeCommand('git.checkout')).catch(
        logFailure(log, 'branch.pick'),
      ),
    'changes.show': () =>
      void Promise.resolve(vscode.commands.executeCommand('workbench.view.scm')).catch(
        logFailure(log, 'changes.show'),
      ),
    'problems.fix': (view) => {
      insert(view)(fixProblemsParts())
      hub.postFromHost(view, { type: 'focus' })
    },
    'changes.review': (view) =>
      void deps
        .repositories()
        .then((repos) => {
          insert(view)(reviewChangesParts(repos))
          hub.postFromHost(view, { type: 'focus' })
        })
        .catch(logFailure(log, 'reviewing changes')),
  }
}
