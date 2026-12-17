/**
 * A file dropped from the system into the chat. A webview gets its bytes but never its path, so
 * the host keeps it as a temporary file and attaches that as the picker would (`partOf`): an
 * image as an image, anything else as a file chip the agent reads by path.
 */
import type { DraftPart } from '@localix-code/contracts'
import { MAX_FILE_BYTES } from '@localix-code/runtime'

import { safeName, tempFile } from '../editor/temp-file.ts'
import type { ProjectFiles } from '../project/project-files.ts'
import { partOf } from './pick-files.ts'

/** Maximum base64 length matching `MAX_FILE_BYTES` so oversized payloads are refused before decoding. */
const MAX_BASE64_LENGTH = Math.ceil(MAX_FILE_BYTES / 3) * 4

export async function droppedFile(
  files: ProjectFiles,
  name: string,
  data: string,
): Promise<DraftPart> {
  if (data.length > MAX_BASE64_LENGTH) {
    throw new Error(`dropped file is over ${MAX_FILE_BYTES / 1024 / 1024} MB`)
  }
  const bytes = Buffer.from(data, 'base64')
  if (bytes.length > MAX_FILE_BYTES) {
    throw new Error(`dropped file is over ${MAX_FILE_BYTES / 1024 / 1024} MB`)
  }
  const uri = await tempFile('dropped', safeName(name), bytes)
  return partOf(files, uri.fsPath)
}
