/**
 * Generate Commit Message, in the Source Control title: the repository's staged changes (or every
 * uncommitted change when nothing is staged) and its recent subjects, read from localixd, go to
 * the agent in one turn of its own (`askOnce`), and the reply becomes the commit box's text. The
 * box is the one Source Control passed the button; from the command palette, with no box, the
 * message is copied for the person to paste. Nothing is committed here.
 */
import type { SettledEvent } from '@localix-code/core'
import type { Log } from '@localix-code/runtime'
import * as vscode from 'vscode'

import { scmRoot } from '../commands/command-args.ts'
import type { NativeCenter } from '../notify/center.ts'
import type { ProjectGit } from '../project/project-git.ts'
import { askOnce } from './ask-once.ts'
import type { OnceConnect } from './ask-once.ts'
import { commitPrompt, messageOf } from './commit-prompt.ts'

const RECENT = 8

/** The repository asked about, and the commit box Source Control gave with it, if any. */
interface Target {
  readonly folder: string
  readonly box: { value: string } | null
}

/** The commit box of a Source Control the button passed: the editor's own, not a git API. */
function boxOf(arg: unknown): { value: string } | null {
  if (typeof arg !== 'object' || arg === null || !('inputBox' in arg)) return null
  const box = arg.inputBox
  return typeof box === 'object' && box !== null && 'value' in box
    ? (box as { value: string })
    : null
}

/** The repository Source Control named, else the workspace's only one. */
async function targetOf(arg: unknown, git: ProjectGit): Promise<Target | null> {
  const box = boxOf(arg)
  const root = scmRoot(arg)
  if (root !== null) return { folder: root, box }
  const folders = await git.folderList()
  return folders.length === 1 && folders[0] !== undefined ? { folder: folders[0], box } : null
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
  target: Target,
  deps: {
    readonly git: ProjectGit
    readonly connect: OnceConnect
    readonly personal: () => string
  },
  log: Log,
): Promise<SettledEvent | null> {
  const { git, connect, personal } = deps
  const staged = (await git.diff(target.folder, true)) ?? ''
  const diff = staged.trim() === '' ? ((await git.diff(target.folder, false)) ?? '') : staged
  if (diff.trim() === '') {
    return ended('There are no changes to describe.')
  }
  const commits = await git.commits(target.folder, RECENT)
  const recent = commits.map((commit) => commit.message.split('\n')[0] ?? '').filter(Boolean)
  // The project's own rules (its `.vscode/settings.json`) win; otherwise the person's, which
  // localixd keeps for every client.
  const set = vscode.workspace
    .getConfiguration('localix', vscode.Uri.file(target.folder))
    .inspect<string>('commitMessage.instructions')
  const rules = set?.workspaceFolderValue ?? set?.workspaceValue ?? personal()
  const text = commitPrompt({ diff, recent, staged: staged.trim() !== '', rules })
  const reply = await askOnce(connect, {
    cwd: target.folder,
    text,
    log: (line) => log.warn(line),
  })
  const message = messageOf(reply)
  if (message === null) {
    return ended('The agent wrote no commit message.')
  }
  if (target.box !== null) {
    target.box.value = message
    return null
  }
  await vscode.env.clipboard.writeText(message)
  return ended('The commit message is copied: paste it into the commit box.')
}

/** `personal` is the person's own rules, kept by localixd (`commitInstructions`). */
export function generateCommitCommand(
  deps: {
    readonly git: ProjectGit
    readonly connect: OnceConnect
    readonly personal: () => string
  },
  log: Log,
  center: NativeCenter,
): vscode.Disposable {
  const run = async (arg: unknown): Promise<void> => {
    const target = await targetOf(arg, deps.git).catch((error: unknown) => {
      log.warn(`finding the repository: ${String(error)}`)
      return null
    })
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
          target === null
            ? ended('Open a Git repository to write its commit message.')
            : write(target, deps, log),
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
