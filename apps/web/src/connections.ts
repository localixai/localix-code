/**
 * The daemons this page connects to: the runtime's `connectionsIn` under the web's key, in the
 * browser's `localStorage`. A link may carry one in its fragment (`#port=…&token=…&folder=…`,
 * as `localixd serve` can print): it is kept and made current, and the fragment leaves the
 * address so the token is not left in the history. What the first version kept (one daemon) is
 * read as a list of one.
 */
import type { Connection, ConnectionsShelf, Settings, Shelf } from '@localix-code/runtime'
import { connectionsIn, defaultName, keptSettings, parseSettings } from '@localix-code/runtime'

const KEY = 'localix.web.daemons'
const OLDER_KEY = 'localix.web.daemon'

function olderOf(shelf: Shelf): Settings | null {
  const raw = shelf.getItem(OLDER_KEY)
  if (raw === null) return null
  try {
    return keptSettings(JSON.parse(raw))
  } catch {
    // Not JSON: nothing of ours.
    return null
  }
}

export const webConnections = (shelf: Shelf): ConnectionsShelf =>
  connectionsIn({ shelf, key: KEY, older: () => olderOf(shelf) })

/** The daemon a link's fragment names, or null when it names none that reads. */
function settingsOfFragment(hash: string): Settings | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''))
  const port = params.get('port')
  const token = params.get('token')
  if (port === null || token === null) return null
  const parsed = parseSettings({ port, token, folder: params.get('folder') ?? '' })
  return parsed.ok ? parsed.settings : null
}

/** Keeps the daemon a link carries, and takes the fragment out of the address. */
export function takeFragment(
  shelf: Shelf,
  place: Pick<Location, 'hash' | 'pathname' | 'search'>,
  history: Pick<History, 'replaceState'>,
): Connection | null {
  const given = settingsOfFragment(place.hash)
  if (given === null) return null
  const kept = webConnections(shelf)
  const same = kept
    .read()
    .all.find((each) => each.port === given.port && each.token === given.token)
  const connection =
    same === undefined
      ? kept.add({ ...given, name: defaultName(given.port) })
      : { ...same, folder: given.folder || same.folder }
  if (same !== undefined) kept.replace(connection)
  history.replaceState(null, '', `${place.pathname}${place.search}`)
  return connection
}
