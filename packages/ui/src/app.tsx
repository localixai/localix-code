/**
 * The ui's root: draws the route the page shows from the view state, through a registry typed
 * over the routes (LS-TYPE-3). While the daemon is missing, failed or stopped, every route shows
 * the connection screen instead, since nothing else can work. Home is a new chat; earlier chats
 * are in the history, a panel over any screen. The editor's file icon theme is heard here. Motion follows the person's
 * reduced-motion setting everywhere.
 */
import type { Route, ViewState } from '@localix-code/contracts'
import type { ComponentProps, FC } from 'react'
import { useRef } from 'react'

import type { AskedScreen, Place, UiHost } from './host.tsx'
import { useHost } from './host.tsx'
import { faceOf } from './home/connection-face.ts'
import { ConnectionScreen } from './home/connection-screen.tsx'
import { useReached } from './home/use-reached.ts'
import { useEngineDown } from './first-run/engine-step.tsx'
import { DraftScreen } from './home/draft-screen.tsx'
import { HistoryProvider } from './home/history.tsx'
import { AccessAsks } from './home/access-ask.tsx'
import { JoinAsks } from './home/account-section.tsx'
import { SessionScreen } from './session/session-screen.tsx'
import type { Slots } from './slots.tsx'
import { Corner, useSlots } from './slots.tsx'
import { UiScope } from './scope.tsx'
import { useMarkAncestors } from './lib/mark-ancestors.ts'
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
  const { here } = useSlots()
  const welcome = useWelcome(here, state.connection.phase)
  const reached = useReached(state.connection.phase)
  const face = faceOf(state.connection.phase, reached, state.connection.problem?.passing === true)
  // Once localixd first answers, a product not yet welcomed shows its welcome over the route.
  if (welcome.show && here !== undefined)
    return <Welcome here={here} done={welcome.done} again={welcome.again} />
  if (face === 'connection') return <NoLink connection={state.connection} post={host.post} />
  const View = ROUTES[route.kind] as FC<{ readonly state: ViewState; readonly route: Route }>
  return (
    <>
      <View state={state} route={route} />
      {face === 'kept' ? <Down connection={state.connection} post={host.post} /> : null}
    </>
  )
}

/** The connection's page, or, where the host keeps this computer's localixd, the page that mends it. */
function NoLink(props: ComponentProps<typeof ConnectionScreen>) {
  return useEngineDown(props.connection) ?? <ConnectionScreen {...props} />
}

/** The connection's page over the kept screen; what it covers is put away (`history.css`). */
function Down(props: ComponentProps<typeof ConnectionScreen>) {
  const box = useRef<HTMLDivElement>(null)
  useMarkAncestors(box, { selector: '.lx-app', attribute: 'data-covered' })
  return (
    <div ref={box} className="lx-down">
      <NoLink {...props} />
    </div>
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
        <JoinAsks account={state.account} machine={state.system?.name ?? 'this computer'} />
        <AccessAsks devices={state.devices} machine={state.system?.name ?? 'this computer'} />
      </div>
    </UiScope>
  )
}
