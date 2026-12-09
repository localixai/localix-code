/**
 * A file dropped from the system into the chat. A webview gets its bytes but never its path, so
 * the host keeps it as a temporary file and attaches that as the picker would (`partOf`): an
 * image as an image, anything else as a file chip the agent reads by path.
 */
import type { DraftPart } from '@localix-code/contracts'

import { safeName, tempFile } from '../editor/temp-file.ts'
import type { ProjectFiles } from '../project/project-files.ts'
import { partOf } from './pick-files.ts'

export async function droppedFile(
  files: ProjectFiles,
  name: string,
  data: string,
): Promise<DraftPart> {
  const uri = await tempFile('dropped', safeName(name), Buffer.from(data, 'base64'))
  return partOf(files, uri.fsPath)
}
