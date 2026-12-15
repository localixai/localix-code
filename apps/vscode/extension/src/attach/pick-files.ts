/**
 * The attach dialog: what the person picks becomes draft parts, images (≤ 4 MiB) as base64 image
 * parts, folders as folder chips and every other file as a file chip the agent reads by path. What
 * a path is, and an image's bytes, are asked of localixd: the extension does not read the disk.
 */
import { basename } from 'node:path'

import type { DraftPart } from '@localix-code/contracts'
import * as vscode from 'vscode'

import type { ProjectFiles } from '../project/project-files.ts'
import { attachAs } from './attachment.ts'

const IMAGE_FILTERS: Readonly<Record<string, string[]>> = {
  Images: ['png', 'jpg', 'jpeg', 'gif', 'webp'],
}

/** A picked or dropped file, by its path, as a draft part. */
export async function partOf(files: ProjectFiles, path: string): Promise<DraftPart> {
  const read = await files.picked(path)
  if (read.folder) return { kind: 'ref', ref: { kind: 'folder', path } }
  const how = attachAs(path, read.size)
  if (how.as === 'file' || read.bytes === null)
    return { kind: 'ref', ref: { kind: 'file', path, lines: null } }
  return {
    kind: 'image',
    mime: how.mime,
    data: Buffer.from(read.bytes).toString('base64'),
    name: basename(path),
  }
}

/** The parts of the files picked; empty when the dialog was closed. `images`: images only. */
export async function pickAttachments(
  files: ProjectFiles,
  images = false,
): Promise<readonly DraftPart[]> {
  const picked = await vscode.window.showOpenDialog({
    canSelectMany: true,
    canSelectFiles: true,
    canSelectFolders: false,
    openLabel: 'Attach',
    title: images ? 'Attach images to the chat' : 'Attach to the chat',
    ...(images ? { filters: IMAGE_FILTERS } : {}),
  })
  return Promise.all((picked ?? []).map((uri) => partOf(files, uri.fsPath)))
}
