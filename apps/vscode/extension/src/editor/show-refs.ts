/**
 * Showing what a chip points at where the editor keeps it, one way per kind of ref (S5): files at
 * their lines, a folder in the explorer, problems in the Problems view (and the file, when it is
 * one file's), a terminal brought forward by its name, a repository's changes, a branch or a
 * commit in Source Control, an issue or a pull request on GitHub. A chat is shown by the page
 * itself. Images and the text a sent message carried are written to a temporary file and opened
 * in a preview tab, named for what they are, so closing the tab asks nothing.
 */
import type { ContextRef } from '@localix-code/contracts'
import * as vscode from 'vscode'

import { openFile, revealInExplorer } from './open-file.ts'
import { safeName, tempFile } from './temp-file.ts'

type Shows = {
  readonly [K in ContextRef['kind']]: (ref: Extract<ContextRef, { kind: K }>) => Thenable<unknown>
}

const command = (id: string) => () => vscode.commands.executeCommand(id)
const scm = command('workbench.view.scm')

function showTerminal(name: string): Thenable<unknown> {
  const terminal = vscode.window.terminals.find((one) => one.name === name)
  if (!terminal) return command('workbench.action.terminal.focus')()
  terminal.show(false)
  return Promise.resolve()
}

const REPO_SLUG = /^[\w.-]+\/[\w.-]+$/

function openWebUrl(raw: string): Thenable<unknown> {
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return Promise.resolve()
    return vscode.env.openExternal(vscode.Uri.parse(parsed.toString()))
  } catch {
    return Promise.resolve()
  }
}

const github = (repo: string, path: string, number: number) =>
  REPO_SLUG.test(repo) && Number.isInteger(number) && number > 0
    ? vscode.env.openExternal(vscode.Uri.parse(`https://github.com/${repo}/${path}/${number}`))
    : Promise.resolve()

const SHOWS: Shows = {
  file: (ref) => openFile(ref.path, ref.lines, false),
  folder: (ref) => revealInExplorer(ref.path),
  selection: (ref) => openFile(ref.path, ref.lines, false),
  symbol: (ref) => openFile(ref.path, ref.lines, false),
  problems: (ref) =>
    command('workbench.actions.view.problems')().then(() =>
      ref.path === null ? undefined : openFile(ref.path, null, false),
    ),
  terminal: (ref) => showTerminal(ref.terminal),
  changes: scm,
  commit: scm,
  branch: scm,
  session: () => Promise.resolve(),
  issue: (ref) => github(ref.repo, 'issues', ref.number),
  pull: (ref) => github(ref.repo, 'pull', ref.number),
  // A browser tab's chip comes only from a chat beside a browser; here its address opens.
  page: (ref) => openWebUrl(ref.url),
  // A comment on a page's element comes from the app's own pages; here its page's address opens.
  element: (ref) => openWebUrl(ref.page.url),
  // A card's chip comes only from the app's chat; the editor has no board to show.
  card: () => Promise.resolve(),
}

export function showRef(ref: ContextRef): Thenable<unknown> {
  const show = SHOWS[ref.kind] as (ref: ContextRef) => Thenable<unknown>
  return show(ref)
}

const EXTENSIONS: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
}

export async function openImage(mime: string, data: string, name: string | null): Promise<void> {
  const ext = EXTENSIONS[mime] ?? 'png'
  const file =
    name && /\.\w{2,4}$/.test(name) ? safeName(name) : `${safeName(name ?? 'image')}.${ext}`
  const uri = await tempFile('images', file, Buffer.from(data, 'base64'))
  await vscode.commands.executeCommand('vscode.open', uri, { preview: true })
}

export async function showText(title: string, text: string): Promise<void> {
  const uri = await tempFile('context', `${safeName(title)}.md`, Buffer.from(text, 'utf8'))
  const document = await vscode.workspace.openTextDocument(uri)
  await vscode.window.showTextDocument(document, { preview: true })
}
