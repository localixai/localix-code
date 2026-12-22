/**
 * Paths as the person reads them in the chat's rows: relative to the workspace folder, with the
 * folder's name in front only when the workspace has several; a path outside stays absolute.
 * And back: a path an agent gives, read from the first folder, as the file the window knows it by
 * (`own-name.ts`).
 */
import { realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'

import * as vscode from 'vscode'

import type { FolderNames } from './own-name.ts'
import { isInside, ownName } from './own-name.ts'
import { localFolders } from './workspace-info.ts'

/** Canonicalizes an existing path, or its closest existing ancestor joined with the remaining tail. */
function realPath(target: string): string {
  const full = resolve(target)
  try {
    return realpathSync(full)
  } catch {
    const parent = dirname(full)
    if (parent === full) return full
    return join(realPath(parent), basename(full))
  }
}

/** The window's folders by both their names. */
const folderNames = (): readonly FolderNames[] =>
  workspaceFolders().map((name) => ({ name, real: realPath(name) }))

/** A path an agent gave: absolute as it is, else from the first workspace folder. */
function uriOf(path: string): vscode.Uri {
  if (isAbsolute(path)) return vscode.Uri.file(path)
  const folder = vscode.workspace.workspaceFolders?.[0]
  return folder === undefined
    ? vscode.Uri.file(path)
    : vscode.Uri.file(join(folder.uri.fsPath, path))
}

/** Resolves `path` and verifies (following symlinks) that it stays inside a workspace folder; the
 *  file under the name the window has it by. */
export function workspaceUriOf(path: string): vscode.Uri {
  const folders = folderNames()
  if (folders.length === 0) throw new Error('no workspace folder is open')
  const canon = realPath(uriOf(path).fsPath)
  if (!folders.some(({ real }) => isInside(canon, real))) {
    throw new Error(`${path} is outside the workspace`)
  }
  return vscode.Uri.file(ownName(canon, folders))
}

/** The file a language server names, under the name the window has it by. */
export function ownUri(uri: vscode.Uri): vscode.Uri {
  if (uri.scheme !== 'file' || vscode.workspace.getWorkspaceFolder(uri) !== undefined) return uri
  return vscode.Uri.file(ownName(uri.fsPath, folderNames()))
}

/** The workspace folders on disk. */
export const workspaceRoots = () => localFolders(vscode.workspace.workspaceFolders)

/** The workspace folders' paths on disk. */
export const workspaceFolders = (): readonly string[] => workspaceRoots().map(({ path }) => path)

export function relativePath(path: string): string {
  const several = (vscode.workspace.workspaceFolders?.length ?? 0) > 1
  return vscode.workspace.asRelativePath(ownUri(vscode.Uri.file(path)), several)
}

/** The folder a path sits in, relative: `packages/core/src`; empty at a folder's root. */
function relativeFolder(path: string): string {
  const folder = dirname(relativePath(path))
  return folder === '.' ? '' : folder
}

/** `file.ts · packages/core/src`, or the name alone at a folder's root. */
export function fileAndFolder(path: string): string {
  const folder = relativeFolder(path)
  return folder.length > 0 ? `${basename(path)} · ${folder}` : basename(path)
}
