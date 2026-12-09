/**
 * Generate Commit Message, in the Source Control title: the repository's staged diff (or every
 * uncommitted change when nothing is staged) and its recent subjects go to the agent in one turn
 * of its own (`askOnce`), and the reply becomes the commit box's text. The person reads it and
 * commits; nothing is committed here.
 */
import type { SettledEvent } from '@localix-code/core'
import type { Log } from '@localix-code/runtime'
import * as vscode from 'vscode'

import { scmRoot } from '../commands/command-args.ts'
import type { NativeCenter } from '../notify/center.ts'
import type { GitRepository } from '../context/git-api.ts'
import { gitApi } from '../context/git-api.ts'
import { askOnce } from './ask-once.ts'
import type { OnceConnect } from './ask-once.ts'
import { commitPrompt, messageOf } from './commit-prompt.ts'

const RECENT = 8

async function repositoryFor(arg: unknown, log: Log): Promise<GitRepository | null> {
  const api = await gitApi(log)
  if (api === null) return null
  const root = scmRoot(arg)
  const named = api.repositories.find((repo) => repo.rootUri.fsPath === root)
  return named ?? (api.repositories.length === 1 ? (api.repositories[0] ?? null) : null)
}

/** What a run of the command ends with, one event of the center: the same id, so each run is news. */
const ended = (
  title: string,
  kind: 'done' | 'failed' = 'done',
  detail: string | null = null,
): SettledEvent =>
  kind === 'done'
    ? { kind, id: 'commit-message', title, detail, actions: [] }
    : {
        kind,
        level: 'error',
        id: 'commit-message',
        title,
        detail,
        actions: [{ id: 'retry', label: 'Retry' }],
      }

async function write(
  repo: GitRepository,
  connect: OnceConnect,
  personal: () => string,
  log: Log,
): Promise<SettledEvent | null> {
  const staged = await repo.diff(true)
  const diff = staged.trim() === '' ? await repo.diff(false) : staged
  if (diff.trim() === '') {
    return ended('There are no changes to describe.')
  }
  const commits = (await repo.log?.({ maxEntries: RECENT })) ?? []
  const recent = commits.map((commit) => commit.message.split('\n')[0] ?? '').filter(Boolean)
  // The project's own rules (its `.vscode/settings.json`) win; otherwise the person's, which
  // localixd keeps for every client.
  const set = vscode.workspace
    .getConfiguration('localix', vscode.Uri.file(repo.rootUri.fsPath))
    .inspect<string>('commitMessage.instructions')
  const rules = set?.workspaceFolderValue ?? set?.workspaceValue ?? personal()
  const text = commitPrompt({ diff, recent, staged: staged.trim() !== '', rules })
  const reply = await askOnce(connect, {
    cwd: repo.rootUri.fsPath,
    text,
    log: (line) => log.warn(line),
  })
  const message = messageOf(reply)
  if (message === null) {
    return ended('The agent wrote no commit message.')
  }
  repo.inputBox.value = message
  return null
}

/** `personal` is the person's own rules, kept by localixd (`commitInstructions`). */
export function generateCommitCommand(
  connect: OnceConnect,
  personal: () => string,
  log: Log,
  center: NativeCenter,
): vscode.Disposable {
  const run = async (arg: unknown): Promise<void> => {
    const repo = await repositoryFor(arg, log)
    const event = {
      kind: 'progress',
      id: 'commit-message',
      title: 'Writing a commit message',
      detail: null,
      share: null,
      cancellable: false,
      actions: [],
    } as const
    // In the Source Control view, where the person pressed the button.
    const where = { location: vscode.ProgressLocation.SourceControl }
    const ending = await center
      .work(
        event,
        async () =>
          repo === null
            ? ended('Open a Git repository to write its commit message.')
            : write(repo, connect, personal, log),
        where,
      )
      .then(undefined, (error: unknown) => {
        log.warn(`The commit message was not written: ${String(error)}`)
        return ended('The commit message was not written', 'failed', String(error))
      })
    if (ending === null) return
    if ((await center.show(ending)) === 'retry') await run(arg)
  }
  return vscode.commands.registerCommand('localix.generateCommitMessage', run)
}
