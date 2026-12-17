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

/** A file name from a label: letters, digits, dots and dashes, no leading dots, at most 60 chars. */
export function safeName(label: string): string {
  return (
    label
      .replace(/[^\w.-]+/g, '-')
      .replace(/^[.-]+|-+$/g, '')
      .slice(0, 60) || 'context'
  )
}

/** Per-user temporary root so multi-user `/tmp` hosts keep attachments isolated (0700). */
function privateRoot(): string {
  const uid = typeof process.getuid === 'function' ? String(process.getuid()) : 'user'
  return join(tmpdir(), `localix-acp-${uid}`)
}

/** Writes `bytes` under the private temporary folder as `name` (made unique by its content). */
export async function tempFile(
  folder: string,
  name: string,
  bytes: Uint8Array,
): Promise<vscode.Uri> {
  const hash = createHash('sha1').update(bytes).digest('hex').slice(0, 8)
  const dir = join(privateRoot(), folder, hash)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const path = join(dir, safeName(name))
  await writeFile(path, bytes, { mode: 0o600 })
  return vscode.Uri.file(path)
}
