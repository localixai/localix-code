/**
 * The ui's root: draws the route the page shows from the view state, through a registry typed
 * over the routes (LS-TYPE-3). While the daemon is missing, failed or stopped, every route shows
 * the connection screen instead, since nothing else can work. Home is a new chat; earlier chats
 * are in the history, a panel over any screen. The editor's file icon theme is heard here. Motion follows the person's
 * reduced-motion setting everywhere.
 */
import type { Route, ViewState } from '@localix-code/contracts'
import type { FC } from 'react'
import { useRef } from 'react'

import type { AskedScreen, Place, UiHost } from './host.tsx'
import { useHost } from './host.tsx'
import { faceOf } from './home/connection-face.ts'
import { ConnectionScreen } from './home/connection-screen.tsx'
import { DraftScreen } from './home/draft-screen.tsx'
import { HistoryProvider } from './home/history.tsx'
import { JoinAsks } from './home/account-section.tsx'
import { SessionScreen } from './session/session-screen.tsx'
import type { Slots } from './slots.tsx'
import { Corner, useSlots } from './slots.tsx'
import { UiScope } from './scope.tsx'
import { useWelcome } from './welcome/use-welcome.ts'
import { Welcome } from './welcome/welcome.tsx'

type RouteViews = {
  readonly [K in Route['kind']]: FC<{
    readonly state: ViewState
    readonly route: Extract<Route, { kind: K }>
  }>
}

const ROUTES: RouteViews = {
  home: ({ state }) => <DraftScreen state={state} />,
  session: ({ state, route }) => (
    <SessionScreen key={route.session} state={state} id={route.session} />
  ),
}

/**
 * The route's screen, or the connection's page. Once the daemon has answered in this page, a drop
 * keeps the screen mounted under the page (`connection-face.ts`): it is the same element in the
 * same place either way, so its return reloads and moves nothing.
 */
function Screen({ state, route }: { readonly state: ViewState; readonly route: Route }) {
  const host = useHost()
  const { here, ownWelcome } = useSlots()
  const welcome = useWelcome(here, state.connection.phase, ownWelcome === true)
  const reached = useRef(false)
  if (state.connection.phase === 'ready') reached.current = true
  const face = faceOf(state.connection.phase, reached.current)
  // Once localixd first answers, a product not yet welcomed shows its welcome over the route.
  if (welcome.show && here !== undefined) return <Welcome here={here} done={welcome.done} />
  if (face === 'connection')
    return <ConnectionScreen connection={state.connection} post={host.post} />
  const View = ROUTES[route.kind] as FC<{ readonly state: ViewState; readonly route: Route }>
  return (
    <>
      <View state={state} route={route} />
      {face === 'kept' ? (
        <div className="lx-down">
          <ConnectionScreen connection={state.connection} post={host.post} />
        </div>
      ) : null}
    </>
  )
}

export interface AppProps {
  readonly state: ViewState
  readonly route: Route
  /** A screen the host asked to show over the route. */
  readonly asked?: AskedScreen | null
  readonly host: UiHost
  readonly place: Place
  /** The host's own widgets, where it has any. */
  readonly slots?: Slots
}

export function App({ state, route, asked = null, host, place, slots = {} }: AppProps) {
  return (
    <UiScope state={state} host={host} place={place} slots={slots}>
      <div className="lx-app">
        <Corner />
        <HistoryProvider state={state} route={route} asked={asked}>
          <Screen state={state} route={route} />
        </HistoryProvider>
        <JoinAsks account={state.account} />
      </div>
    </UiScope>
  )
}
