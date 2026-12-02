/**
 * The attach dialog: what the person picks becomes draft parts, images (≤ 5 MB) as base64 image
 * parts, folders as folder chips and every other file as a file chip the agent reads by path.
 */
import { basename } from 'node:path'

import type { DraftPart } from '@localix-code/contracts'
import * as vscode from 'vscode'

import { attachAs } from './attachment.ts'

const IMAGE_FILTERS: Readonly<Record<string, string[]>> = {
  Images: ['png', 'jpg', 'jpeg', 'gif', 'webp'],
}

/** A picked or dropped resource as a draft part. */
export async function partOf(uri: vscode.Uri): Promise<DraftPart> {
  const stat = await vscode.workspace.fs.stat(uri)
  if ((stat.type & vscode.FileType.Directory) !== 0) {
    return { kind: 'ref', ref: { kind: 'folder', path: uri.fsPath } }
  }
  const how = attachAs(uri.fsPath, stat.size)
  if (how.as === 'file')
    return { kind: 'ref', ref: { kind: 'file', path: uri.fsPath, lines: null } }
  const bytes = await vscode.workspace.fs.readFile(uri)
  return {
    kind: 'image',
    mime: how.mime,
    data: Buffer.from(bytes).toString('base64'),
    name: basename(uri.fsPath),
  }
}

/** The parts of the files picked; empty when the dialog was closed. `images`: images only. */
export async function pickAttachments(images = false): Promise<readonly DraftPart[]> {
  const picked = await vscode.window.showOpenDialog({
    canSelectMany: true,
    canSelectFiles: true,
    canSelectFolders: false,
    openLabel: 'Attach',
    title: images ? 'Attach images to the chat' : 'Attach to the chat',
    ...(images ? { filters: IMAGE_FILTERS } : {}),
  })
  return Promise.all((picked ?? []).map(partOf))
}
