/**
 * The folders whose Git chips stood over the composer at the last visit, kept in this browser's
 * storage (the newest 200), so a load draws their place before the folder's Git is read and the
 * composer under them does not move as they come. A folder read as no repository is taken out; a
 * storage that refuses keeps nothing, and the row comes as it did before.
 */
const KEY = 'localix.git.chips'
const MOST = 200

function read(): readonly string[] {
  try {
    const kept: unknown = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? '[]')
    return Array.isArray(kept) ? kept.filter((one): one is string => typeof one === 'string') : []
  } catch {
    return []
  }
}

let folders: readonly string[] = read()

/** Whether the chips stood for `folder` when it was last read. */
export const chipsStood = (folder: string): boolean => folders.includes(folder)

/** `folder` was read: with chips (`stood`), or as a place that has none. */
export function keepChips(folder: string, stood: boolean): void {
  if (chipsStood(folder) === stood) return
  folders = stood ? [...folders, folder].slice(-MOST) : folders.filter((one) => one !== folder)
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(folders))
  } catch {
    // Kept for this visit only.
  }
}
