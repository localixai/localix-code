/**
 * The pages: one that comes up gets the whole state (`snapshot`) and then the ops after it, and
 * the route it last showed; one that goes away is only forgotten (S22: closing a page never
 * cancels a turn or closes a session). Routes are remembered for the next run (`persist`).
 */
import type { Route, ViewId } from '@localix-code/contracts'

import { openSession } from './open.ts'
import type { Tx } from './tx.ts'
import { post } from './tx.ts'

export function remember(tx: Tx, view: ViewId, route: Route): void {
  tx.state = { ...tx.state, routes: { ...tx.state.routes, [view]: route } }
}

export function onViewOpened(tx: Tx, view: ViewId, opened: Route | null): void {
  if (!tx.state.views.includes(view)) {
    tx.state = { ...tx.state, views: [...tx.state.views, view] }
  }
  if (opened !== null) remember(tx, view, opened)
  const route: Route = tx.state.routes[view] ?? { kind: 'home' }
  if ('session' in route) openSession(tx, route.session, null)
  post(tx, view, { type: 'ops', ops: [{ op: 'snapshot', state: tx.state.view }] })
  post(tx, view, { type: 'route', route })
}

/**
 * A page went away. Its route is kept only when the page can come back with the same id (the
 * sidebar's); an editor tab's id is never reused, so its route goes with it.
 */
export function onViewClosed(tx: Tx, view: ViewId, returns: boolean): void {
  const { [view]: _gone, ...routes } = tx.state.routes
  tx.state = {
    ...tx.state,
    views: tx.state.views.filter((open) => open !== view),
    routes: returns ? tx.state.routes : routes,
  }
}

export function onRoute(tx: Tx, view: ViewId, route: Route): void {
  remember(tx, view, route)
  if ('session' in route) openSession(tx, route.session, null)
}
