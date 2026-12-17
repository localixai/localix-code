/**
 * Paths as the person reads them in the chat's rows: relative to the workspace folder, with the
 * folder's name in front only when the workspace has several; a path outside stays absolute.
 * And back: a path an agent gives, read from the first folder.
 */
import { realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path'

import * as vscode from 'vscode'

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

/** Whether `target` resolves inside `root` (or equals `root`). */
function insideRoot(target: string, root: string): boolean {
  const canonRoot = realPath(root)
  return target === canonRoot || target.startsWith(`${canonRoot}${sep}`)
}

/** A path an agent gave: absolute as it is, else from the first workspace folder. */
function uriOf(path: string): vscode.Uri {
  if (isAbsolute(path)) return vscode.Uri.file(path)
  const folder = vscode.workspace.workspaceFolders?.[0]
  return folder === undefined
    ? vscode.Uri.file(path)
    : vscode.Uri.file(join(folder.uri.fsPath, path))
}

/** Resolves `path` and verifies (following symlinks) that it stays inside a workspace folder. */
export function workspaceUriOf(path: string): vscode.Uri {
  const uri = uriOf(path)
  const roots = workspaceFolders()
  if (roots.length === 0) throw new Error('no workspace folder is open')
  const canon = realPath(uri.fsPath)
  if (!roots.some((root) => insideRoot(canon, root))) {
    throw new Error(`${path} is outside the workspace`)
  }
  return vscode.Uri.file(canon)
}

/** The workspace folders' paths on disk (`file` folders only). */
export function workspaceFolders(): readonly string[] {
  return (vscode.workspace.workspaceFolders ?? []).flatMap((folder) =>
    folder.uri.scheme === 'file' ? [folder.uri.fsPath] : [],
  )
}

export function relativePath(path: string): string {
  const several = (vscode.workspace.workspaceFolders?.length ?? 0) > 1
  return vscode.workspace.asRelativePath(path, several)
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
