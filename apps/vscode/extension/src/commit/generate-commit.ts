/**
 * Generate Commit Message, in the Source Control title: the repository's staged diff (or every
 * uncommitted change when nothing is staged) and its recent subjects go to the agent in one turn
 * of its own (`askOnce`), and the reply becomes the commit box's text. The person reads it and
 * commits; nothing is committed here.
 */
import type { Log } from '@localix-code/runtime'
import * as vscode from 'vscode'

import { scmRoot } from '../commands/command-args.ts'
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

async function write(
  repo: GitRepository,
  connect: OnceConnect,
  personal: () => string,
  log: Log,
): Promise<void> {
  const staged = await repo.diff(true)
  const diff = staged.trim() === '' ? await repo.diff(false) : staged
  if (diff.trim() === '') {
    void vscode.window.showInformationMessage('There are no changes to describe.')
    return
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
    void vscode.window.showWarningMessage('The agent wrote no commit message.')
    return
  }
  repo.inputBox.value = message
}

/** `personal` is the person's own rules, kept by localixd (`commitInstructions`). */
export function generateCommitCommand(
  connect: OnceConnect,
  personal: () => string,
  log: Log,
): vscode.Disposable {
  return vscode.commands.registerCommand('localix.generateCommitMessage', async (arg: unknown) => {
    const repo = await repositoryFor(arg, log)
    if (repo === null) {
      void vscode.window.showInformationMessage(
        'Open a Git repository to write its commit message.',
      )
      return
    }
    const title = 'Writing a commit message'
    const where = { location: vscode.ProgressLocation.SourceControl, title }
    try {
      await vscode.window.withProgress(where, () => write(repo, connect, personal, log))
    } catch (error: unknown) {
      log.warn(`The commit message was not written: ${String(error)}`)
      void vscode.window.showErrorMessage(`The commit message was not written: ${String(error)}`)
    }
  })
}
