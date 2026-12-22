/**
 * What the core asked to keep between runs, read back from VS Code's workspace state, and the
 * route of an editor tab's page, read from what the page saved of itself. Both were written by an
 * earlier version of this extension, so they are parsed at the edge like any outside input (S18):
 * anything that does not parse is dropped and the core starts fresh.
 */
import type { Route } from '@localix-code/contracts'
import {
  array,
  branded,
  fields,
  literal,
  orNull,
  record,
  sessionId,
  string,
  tagged,
  viewId,
} from '@localix-code/contracts'
import type { Persisted } from '@localix-code/core'

export const PERSISTED_KEY = 'localix.core'

const session = branded(sessionId)

const route = tagged<'kind', Route>('kind', {
  home: fields({ kind: literal('home') }),
  session: fields({ kind: literal('session'), session }),
})

const page = fields({ route })

/** The route in what a page saved of itself (the ui's `Saved`: the route beside its drafts), or
 *  null when absent or invalid. */
export const decodePageRoute = (saved: unknown): Route | null => page(saved)?.route ?? null

const shape = fields({
  routes: record(route),
  open: array(fields({ id: session, cwd: string, cursor: orNull(string) })),
})

export function decodePersisted(input: unknown): Persisted | null {
  const decoded = shape(input)
  if (decoded === null) return null
  const routes: Persisted['routes'] = {}
  for (const [key, value] of Object.entries(decoded.routes)) {
    const id = viewId(key)
    if (id !== null) Object.assign(routes, { [id]: value })
  }
  return { routes, open: decoded.open }
}
