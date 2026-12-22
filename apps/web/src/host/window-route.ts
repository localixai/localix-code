/**
 * The Web's window and its route (`window-router.ts` of the ui): the route starts from the place
 * the page's address names, its chat put in front, and the page's chat and the route's stay one:
 * a chat the person picks (the side, ⌘P, a new chat sent) writes the address in place and takes
 * Settings off, as a chat told to show always did; a chat an entry names, as Back or Forward
 * arrives, is shown. A window whose address names no place inside (the app opened afresh, a new
 * tab) opens on the chat it showed last (`kept-place.ts`); a tab carried in goes in front. A chat
 * named that the machine's whole list no longer holds (deleted elsewhere) gives way to a new
 * chat, quietly, the address corrected and Settings left as it stands. A window with no machine
 * holds its place the same way, though Settings is all it can name.
 */
import type { Route, WindowRoute } from '@localix-code/contracts'
import { NO_PLACE, readRoute } from '@localix-code/contracts'
import type { PageStore, RoutePort } from '@localix-code/ui'
import { followRoute, goTo, routeNow, routeStart, startRoute, stopRoute } from '@localix-code/ui'

export interface WindowRouteParts {
  readonly store: PageStore
  /** The place the address named as the page opened (`machine-location.ts`). */
  readonly first: WindowRoute
  /** Whether the address named a place inside the window, else only the machine and project. */
  readonly named: boolean
  /** A tab carried into this window: its chat goes in front (`window-place.ts`). */
  readonly carried: Route | null
  /** The chat this window of the project showed last (`kept-place.ts`). */
  readonly kept: Route | null
  readonly port: RoutePort
}

const chatOf = (route: Route): WindowRoute['chat'] => ('session' in route ? route.session : null)
const routeTo = (chat: WindowRoute['chat']): Route =>
  chat === null ? { kind: 'home' } : { kind: 'session', session: chat }

/** Starts the window's route and keeps the page's chat one with it; the returned call stops. */
export function openWindowRoute(parts: WindowRouteParts): () => void {
  const { store, first } = parts
  const chosen = parts.carried ?? (parts.named ? null : parts.kept)
  startRoute(parts.port, chosen === null ? first : { ...first, chat: chatOf(chosen) })
  store.host.navigate(routeTo(routeNow().chat))
  const mine = routeStart()
  // Another start of the route (another window made in this page) ends this one's following.
  const ended = () => {
    if (routeStart() === mine) return false
    stop()
    return true
  }
  const stops = [
    store.subscribe(() => {
      if (ended()) return
      const chat = chatOf(store.snapshot().route)
      if (chat !== routeNow().chat) goTo({ ...routeNow(), chat, settings: null }, 'place')
    }),
    followRoute(() => {
      if (ended()) return
      const { chat } = routeNow()
      if (chat === chatOf(store.snapshot().route)) return
      store.host.navigate(routeTo(chat))
      leaveIfGone(store)
    }),
  ]
  leaveIfGone(store)
  function stop() {
    for (const each of stops.splice(0)) each()
  }
  return stop
}

/**
 * Starts the route of a window with no machine: Settings and its pages are then steps of the tab's
 * history as they are in every other window, so Back leaves them for the window and not the app.
 * The returned call stops it, unless another window's route has started since.
 */
export function openBareRoute(port: RoutePort): () => void {
  startRoute(port, { ...NO_PLACE, settings: readRoute(port.read())?.settings ?? null })
  const mine = routeStart()
  return () => {
    if (routeStart() === mine) stopRoute()
  }
}

/** A chat named from before that the machine's whole list no longer holds gives way to a new
 *  chat as the list completes; one it holds, or another chat shown meanwhile, stays. */
function leaveIfGone(store: PageStore): void {
  const named = routeNow().chat
  if (named === null) return
  const heard = (): boolean => {
    const { view } = store.snapshot()
    if (view.listing !== 'complete') return false
    if (routeNow().chat === named && !view.sessions.some((row) => row.id === named))
      goTo({ ...routeNow(), chat: null }, 'place')
    return true
  }
  // The list may be whole already (a link in an open window); else it is waited for.
  if (heard()) return
  const start = routeStart()
  const stop = store.subscribe(() => {
    if (routeStart() !== start || heard()) stop()
  })
}

/** A tab's address held in memory, for a window made with no page around it (a test). */
export function memoryPort(): RoutePort {
  const entry = { address: '', state: {} as unknown }
  return {
    read: () => entry.address,
    state: () => entry.state,
    push: (address, state) => Object.assign(entry, { address, state }),
    replace: (address, state) => Object.assign(entry, { address, state }),
    back: () => undefined,
    reload: () => undefined,
    listen: () => () => undefined,
  }
}
