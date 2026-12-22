/**
 * Files the chat keeps for the editor or the agent under the system's temporary folder: an image
 * shown in a tab, a file dropped from the system. Named for what they are, each
 * in a folder named by its content, so the same bytes land on the same path. The system's temporary
 * folder may be shared with other people of the computer, so ours is checked before each write.
 */
import { createHash } from 'node:crypto'
import { lstat, mkdir, writeFile } from 'node:fs/promises'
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

/**
 * The person's own folder there, made closed to others (0700) or found so. Its name is known to
 * everyone, so one that is a link, another person's or open to others is refused: whoever holds it
 * could change what is written in it. Windows has no such owner and mode, and gives each person a
 * temporary folder of their own.
 */
async function privateRoot(): Promise<string> {
  const uid = process.getuid?.()
  const root = join(tmpdir(), `localix-acp-${uid ?? 'user'}`)
  await mkdir(root, { recursive: true, mode: 0o700 })
  if (uid === undefined) return root
  const at = await lstat(root)
  if (!at.isDirectory() || at.uid !== uid || (at.mode & 0o077) !== 0)
    throw new Error(`${root} is not a folder of yours alone, so nothing is kept in it: remove it`)
  return root
}

/** Writes `bytes` under the private temporary folder as `name` (made unique by its content). */
export async function tempFile(
  folder: string,
  name: string,
  bytes: Uint8Array,
): Promise<vscode.Uri> {
  const hash = createHash('sha1').update(bytes).digest('hex').slice(0, 8)
  const dir = join(await privateRoot(), folder, hash)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const path = join(dir, safeName(name))
  await writeFile(path, bytes, { mode: 0o600 })
  return vscode.Uri.file(path)
}
