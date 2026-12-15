/**
 * What a route says of the workspace, read by its kind through one table: the work session it is
 * in (a chat's, or the new chat's), and the chat it shows, if any.
 */
import type { Route } from '@localix-code/contracts'

type ByKind<T> = { readonly [K in Route['kind']]: (route: Extract<Route, { kind: K }>) => T }

const read = <T>(table: ByKind<T>, route: Route): T =>
  (table[route.kind] as (route: Route) => T)(route)

/** The work session of a route that shows no chat: the new chat's (`new-work.ts`). */
export const NEW_WORK = 'new'

const SESSIONS: ByKind<string> = { home: () => NEW_WORK, session: (route) => route.session }
const CHATS: ByKind<string | null> = { home: () => null, session: (route) => route.session }

/** The work session a route is in: a chat's, or the new chat's. */
export const sessionOf = (route: Route): string => read(SESSIONS, route)

/** The chat a route shows; none on the new chat. */
export const chatOf = (route: Route): string | null => read(CHATS, route)
