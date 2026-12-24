/**
 * What the native title says for a chat page, pure: the page's route (from the `route` messages
 * posted to it and the `route` intents it sends) as the context key's value, the session it
 * shows and that session's title from the host's copy of the view state; and which session
 * actions the device allows (`connection.denied`).
 */
import type { HostMessage, Intent, Route, SessionId, ViewState } from '@localix-code/contracts'

export interface RouteTitle {
  readonly key: Route['kind']
  readonly session: SessionId | null
  /** The session's title; empty on the home route or before the session is known. */
  readonly title: string
}

/** The route a host message or a page intent carries, if it is one. */
export function routeIn(value: HostMessage | Intent): Route | null {
  return 'route' in value ? value.route : null
}

export function routeTitle(route: Route, state: ViewState): RouteTitle {
  if (!('session' in route)) return { key: route.kind, session: null, title: '' }
  const open = state.open[route.session]?.title ?? ''
  const row = state.sessions.find((entry) => entry.id === route.session)?.title ?? ''
  return { key: route.kind, session: route.session, title: open.length > 0 ? open : row }
}

/** The context keys that show Rename and Delete, from what the device denies. */
export function allowedActions(state: ViewState): {
  readonly rename: boolean
  readonly delete: boolean
} {
  const { denied } = state.connection
  return {
    rename: !denied.includes('sessions.rename'),
    delete: !denied.includes('sessions.delete'),
  }
}
