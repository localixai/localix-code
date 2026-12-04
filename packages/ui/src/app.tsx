/**
 * The ui's root: draws the route the page shows from the view state, through a registry typed
 * over the routes (LS-TYPE-3). While the daemon is missing, failed or stopped, every route shows
 * the connection screen instead, since nothing else can work. Home is a new chat; earlier chats
 * are in the history, a panel over any screen. The editor's file icon theme is heard here. Motion follows the person's
 * reduced-motion setting everywhere.
 */
import type { Phase, Route, ViewState } from '@localix-code/contracts'
import { MotionConfig } from 'motion/react'
import type { FC } from 'react'

import { AbilitiesProvider } from './abilities.tsx'
import type { Place, UiHost } from './host.tsx'
import { HostProvider, PlaceProvider, useHost } from './host.tsx'
import { ConnectionScreen } from './home/connection-screen.tsx'
import { IconThemeProvider } from './controls/file-icon.tsx'
import { DraftScreen } from './home/draft-screen.tsx'
import { HistoryProvider } from './home/history.tsx'
import { SessionScreen } from './session/session-screen.tsx'
import type { Slots } from './slots.tsx'
import { Corner, SlotsProvider } from './slots.tsx'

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

/** The phases in which the daemon cannot be talked to. */
const DOWN: { readonly [P in Phase]: boolean } = {
  starting: false,
  ready: false,
  missing: true,
  failed: true,
  stopped: true,
}

function Screen({ state, route }: { readonly state: ViewState; readonly route: Route }) {
  const host = useHost()
  if (DOWN[state.connection.phase])
    return <ConnectionScreen connection={state.connection} post={host.post} />
  const View = ROUTES[route.kind] as FC<{ readonly state: ViewState; readonly route: Route }>
  return <View state={state} route={route} />
}

export interface AppProps {
  readonly state: ViewState
  readonly route: Route
  readonly host: UiHost
  readonly place: Place
  /** The host's own widgets, where it has any. */
  readonly slots?: Slots
}

export function App({ state, route, host, place, slots = {} }: AppProps) {
  return (
    <MotionConfig reducedMotion="user">
      <HostProvider value={host}>
        <AbilitiesProvider value={state.host}>
          <PlaceProvider value={place}>
            <SlotsProvider value={slots}>
              <IconThemeProvider>
                <div className="lx-app">
                  <Corner />
                  <HistoryProvider state={state} route={route}>
                    <Screen state={state} route={route} />
                  </HistoryProvider>
                </div>
              </IconThemeProvider>
            </SlotsProvider>
          </PlaceProvider>
        </AbilitiesProvider>
      </HostProvider>
    </MotionConfig>
  )
}
