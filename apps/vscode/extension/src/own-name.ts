/**
 * A file's name as the window has it. A person may open a folder through a link (`~/work` on
 * another disk): the editor and its language servers know every file in it by the link's name,
 * while an agent, started in the folder the disk has, names it by the disk's. Opened by both names
 * one file is two to the editor, each with its own text, and the servers answer of the wrong one.
 */
import { join, relative, sep } from 'node:path'

/** A folder of the window: its name there, and the path it has on the disk. */
export interface FolderNames {
  readonly name: string
  readonly real: string
}

/** Whether `path` is `folder` or in it. */
export const isInside = (path: string, folder: string): boolean =>
  path === folder || path.startsWith(folder.endsWith(sep) ? folder : `${folder}${sep}`)

/** `path`, as the disk has it, under the name of the window's folder it is in; as it is when it
 *  is in none. */
export function ownName(path: string, folders: readonly FolderNames[]): string {
  const folder = folders.find(({ name, real }) => name !== real && isInside(path, real))
  return folder === undefined ? path : join(folder.name, relative(folder.real, path))
}
