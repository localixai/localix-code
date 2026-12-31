/**
 * Files dropped from the computer, where the host knows their real places (a computer's app: the
 * macOS shell reads them for the page). The page's drop is the same drop (`use-drag.ts`); this
 * port only adds what a browser cannot: each dropped file's path, a folder's contents, a file's
 * bytes read by the host. A drag begun in another app leaves that one in front with the keys: the
 * host brings the window forward as it ends here (`followDrops`), for what is written next is
 * written in it. Where no host gives it (a browser), a drop goes on with the files the
 * browser hands over. The steps that write dropped places into a project's folder are planned
 * here, purely: each folder made before what goes into it, files over the drops' limit left out.
 */
import { joinPath } from '../lib/paths.ts'

/** One place dropped: its whole path on the computer, its name, whether a folder, its size. */
export interface ComputerPlace {
  readonly path: string
  readonly name: string
  readonly folder: boolean
  readonly size: number
}

/** An entry under a dropped folder: its path from the folder (`/`-separated). */
export interface Walked {
  readonly path: string
  readonly folder: boolean
  readonly size: number
}

export interface ComputerFiles {
  /** The places of the files the page's drop just got, by their names (every place dropped
   *  where it got no file: a folder alone); none it cannot tell. */
  readonly dropped: (names: readonly string[]) => Promise<readonly ComputerPlace[]>
  /** A dropped file's bytes, as base64. */
  readonly read: (path: string) => Promise<string>
  /** Everything under a dropped folder, each folder before what is in it. */
  readonly walk: (path: string) => Promise<readonly Walked[]>
  /** Something was let go here while another app had the keys: the window takes them. */
  readonly takesKeys: () => void
}

let port: ComputerFiles | null = null

/** The host gives the computer's files' places as the page starts; null takes it back (a test). */
export const setComputerFiles = (given: ComputerFiles | null): void => {
  port = given
}

/** The host's port, or null where drops bring the browser's files alone. */
export const computerFiles = (): ComputerFiles | null => port

/** Brings the window the keys with each drop that comes from another app, until the returned call. */
export function followDrops({ takesKeys }: Pick<ComputerFiles, 'takesKeys'>): () => void {
  const landed = () => {
    if (!document.hasFocus()) takesKeys()
  }
  // Before the page has read it: what it puts into the field then finds the window its own.
  window.addEventListener('drop', landed, true)
  return () => window.removeEventListener('drop', landed, true)
}

/** The largest file a drop writes or attaches. */
export const MAX_DROP_BYTES = 25 * 1024 * 1024

/** One step of a drop into a folder: a folder made, or a file written from its place. */
export type Step = { readonly mkdir: string } | { readonly write: string; readonly from: string }

/**
 * The steps that put `places` into the project's folder `dir` ('' for the project), a folder's
 * entries from `walked` (by the folder's path), and how many files were over `most` and left out.
 */
export function stepsInto(
  dir: string,
  places: readonly ComputerPlace[],
  walked: ReadonlyMap<string, readonly Walked[]>,
  most: number = MAX_DROP_BYTES,
): { readonly steps: readonly Step[]; readonly over: number } {
  const steps: Step[] = []
  let over = 0
  const file = (to: string, from: string, size: number) => {
    if (size > most) over += 1
    else steps.push({ write: to, from })
  }
  for (const place of places) {
    const top = joinPath(dir, place.name)
    if (!place.folder) {
      file(top, place.path, place.size)
      continue
    }
    steps.push({ mkdir: top })
    for (const entry of walked.get(place.path) ?? []) {
      const to = joinPath(top, entry.path)
      if (entry.folder) steps.push({ mkdir: to })
      else file(to, `${place.path}/${entry.path}`, entry.size)
    }
  }
  return { steps, over }
}
