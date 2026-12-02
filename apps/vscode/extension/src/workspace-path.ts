/**
 * Paths as the person reads them in the chat's rows: relative to the workspace folder, with the
 * folder's name in front only when the workspace has several; a path outside stays absolute.
 */
import { basename, dirname } from 'node:path'

import * as vscode from 'vscode'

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
