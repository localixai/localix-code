/**
 * The `Localix:` commands: a new chat, a chat in an editor tab, context into the composer (the
 * selection, files and folders, a terminal's last command, a repository's changes, the
 * problems, the light bulb's fix and ask, and the editor's and the Test Explorer's requests), focus, the daemon's restart, logs and settings,
 * and the lab's tip page, the last icon of the chat's title bar. Each only asks the `Chat`; every context command inserts chips through `insert`.
 */
import type { DraftPart } from '@localix-code/contracts'
import * as vscode from 'vscode'

import { partOf } from '../attach/pick-files.ts'
import type { OnceConnect } from '../commit/ask-once.ts'
import type { NativeCenter } from '../notify/center.ts'
import { generateCommitCommand } from '../commit/generate-commit.ts'
import type { ProjectGit, RepoSummary } from '../project/project-git.ts'
import type { Chat } from '../chat.ts'
import type { Log } from '@localix-code/runtime'
import type { ProjectFiles } from '../project/project-files.ts'
import { ASK_COMMAND, askParts, FIX_COMMAND, fixParts } from './code-actions.ts'
import { actionArgs, scmRoot, terminalName } from './command-args.ts'
import { editorRequestCommands } from './editor-requests.ts'
import { changeRefs, fixProblemsParts, reviewChangesParts } from './request-parts.ts'
import { selectionLines } from '@localix-code/runtime'
import { DAEMON_SETTINGS, settingsQuery } from './settings-places.ts'
import { webviewMenuCommands } from './webview-menus.ts'

/** Where Buy Us a Coffee leads: the lab's tip page. */
const SUPPORT_URL = 'https://buymeacoffee.com/localix'

export interface CommandDeps {
  readonly chat: Chat
  readonly repositories: () => Promise<readonly RepoSummary[]>
  readonly log: Log
  /** Installs localixd now. */
  readonly install: () => void
  /** A connection of its own for one turn that leaves nothing behind (a commit message). */
  readonly once: OnceConnect
  /** The person's own rules for commit messages, as localixd keeps them. */
  readonly commitInstructions: () => string
  /** The event center: progress and failures on the editor's own surfaces. */
  readonly center: NativeCenter
  /** The project's files, through localixd. */
  readonly files: ProjectFiles
  /** The workspace's Git, through localixd. */
  readonly git: ProjectGit
}

function selectionParts(editor: vscode.TextEditor): readonly DraftPart[] {
  const { document } = editor
  return editor.selections.map((selection): DraftPart => {
    if (document.uri.scheme !== 'file') {
      const range = selection.isEmpty ? document.lineAt(selection.active.line).range : selection
      return { kind: 'text', text: document.getText(range) }
    }
    const lines = selectionLines(selection.start, selection.end)
    return { kind: 'ref', ref: { kind: 'selection', path: document.uri.fsPath, lines } }
  })
}

function fileParts(
  files: ProjectFiles,
  clicked: unknown,
  all: unknown,
): Promise<readonly DraftPart[]> {
  const picked: unknown[] = Array.isArray(all) && all.length > 0 ? all : [clicked]
  const fromEditor = vscode.window.activeTextEditor?.document.uri
  const uris = picked.filter((item): item is vscode.Uri => item instanceof vscode.Uri)
  const list = uris.length > 0 ? uris : fromEditor === undefined ? [] : [fromEditor]
  const onDisk = list.filter((uri) => uri.scheme === 'file')
  return Promise.all(onDisk.map((uri) => partOf(files, uri.fsPath)))
}

function terminalParts(arg: unknown): readonly DraftPart[] {
  const name = terminalName(arg) ?? vscode.window.activeTerminal?.name ?? null
  return name === null ? [] : [{ kind: 'ref', ref: { kind: 'terminal', terminal: name } }]
}

async function changeParts(arg: unknown, deps: CommandDeps): Promise<readonly DraftPart[]> {
  const root = scmRoot(arg)
  return changeRefs(
    (await deps.repositories()).filter((repo) => root === null || repo.folder === root),
  )
}

function run(id: string, action: (...args: unknown[]) => unknown): vscode.Disposable {
  return vscode.commands.registerCommand(id, action)
}

/** Inserts the parts when there are any. */
function insertSome(chat: Chat, parts: readonly DraftPart[]): Promise<void> | undefined {
  return parts.length > 0 ? chat.insert(parts) : undefined
}

function contextCommands(deps: CommandDeps): vscode.Disposable[] {
  const { chat } = deps
  return [
    run('localix.addSelection', () => {
      const editor = vscode.window.activeTextEditor
      return editor === undefined ? undefined : chat.insert(selectionParts(editor))
    }),
    run('localix.addFile', (clicked, all) =>
      fileParts(deps.files, clicked, all).then((parts) => insertSome(chat, parts)),
    ),
    run('localix.addTerminal', (arg) => insertSome(chat, terminalParts(arg))),
    run('localix.addChanges', (arg) =>
      changeParts(arg, deps).then((parts) => insertSome(chat, parts)),
    ),
    run('localix.addProblems', () =>
      chat.insert([{ kind: 'ref', ref: { kind: 'problems', path: null } }]),
    ),
    run('localix.fixProblems', () => chat.insert(fixProblemsParts())),
    run('localix.reviewChanges', () =>
      deps.repositories().then((repos) => insertSome(chat, reviewChangesParts(repos))),
    ),
    run(FIX_COMMAND, (...args) => {
      const parsed = actionArgs(args)
      return parsed === null
        ? undefined
        : chat.insert(fixParts(parsed.path, parsed.lines, parsed.messages))
    }),
    run(ASK_COMMAND, (...args) => {
      const parsed = actionArgs(args)
      return parsed === null ? undefined : chat.insert(askParts(parsed.path, parsed.lines))
    }),
  ]
}

export function registerCommands(deps: CommandDeps): vscode.Disposable[] {
  const { chat } = deps
  return [
    run('localix.newChat', () => chat.reveal({ kind: 'home' }).then(() => chat.focus())),
    run('localix.openChatInEditor', () => chat.openInEditor({ kind: 'home' })),
    ...contextCommands(deps),
    ...editorRequestCommands(chat),
    generateCommitCommand(
      { git: deps.git, connect: deps.once, personal: deps.commitInstructions },
      deps.log,
      deps.center,
    ),
    ...webviewMenuCommands(chat, deps.log),
    run('localix.focus', () => chat.focus()),
    run('localix.restartDaemon', () => chat.restart()),
    run('localix.installDaemon', () => deps.install()),
    run('localix.showLogs', () => chat.showLogs()),
    run('localix.openDaemonSettings', () =>
      vscode.commands.executeCommand(
        'workbench.action.openSettings',
        settingsQuery(DAEMON_SETTINGS),
      ),
    ),
    run('localix.support', () => vscode.env.openExternal(vscode.Uri.parse(SUPPORT_URL))),
  ]
}
