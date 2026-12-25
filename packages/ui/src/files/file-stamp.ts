/**
 * Whether a file read before is still the same, asked without reading it again: its size and when
 * it last changed say so. The project tells a change up to once a second
 * while an agent works, and a picture read whole each time is megabytes over a phone's link.
 */
import type { Stamp } from '@localix-code/contracts'

import type { FilesPort } from './files-port.ts'

/** Whether the file at `path` still has the `stamp` it was read with; false where that cannot be
 *  told (the host reads no parts, the file went), and the file is then read whole. */
export async function stillAs(
  { stamp: read }: FilesPort,
  path: string,
  stamp: Stamp | undefined,
): Promise<boolean> {
  if (read === undefined || stamp === undefined) return false
  const now = await read(path).catch(() => null)
  return now !== null && now.size === stamp.size && now.modified === stamp.modified
}
