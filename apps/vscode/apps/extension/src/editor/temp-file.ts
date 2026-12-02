/**
 * Files the chat keeps for the editor or the agent under the system's temporary folder: an image
 * or sent context shown in a tab, a file dropped from the system. Named for what they are, each
 * in a folder named by its content, so the same bytes land on the same path.
 */
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import * as vscode from 'vscode'

/** A file name from a label: letters, digits, dots and dashes, at most 60 of them. */
export function safeName(label: string): string {
  return (
    label
      .replace(/[^\w.-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'context'
  )
}

/** Writes `bytes` under the temporary folder as `name` (made unique by its content). */
export async function tempFile(
  folder: string,
  name: string,
  bytes: Uint8Array,
): Promise<vscode.Uri> {
  const hash = createHash('sha1').update(bytes).digest('hex').slice(0, 8)
  const dir = join(tmpdir(), 'localix-acp', folder, hash)
  await mkdir(dir, { recursive: true })
  const path = join(dir, name)
  await writeFile(path, bytes)
  return vscode.Uri.file(path)
}
