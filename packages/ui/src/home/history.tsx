/**
 * The panels over the screen. The chat history: the view's History action (the host's `show`) or
 * the new chat's start page opens the session list (search, this workspace or every folder,
 * grouped by day), and picking a chat routes to it. The usage: a press on the composer's usage
 * ring opens every harness's plan usage. The agents: the model picker's Manage Agents or the
 * host's `show` of `agents` opens the harnesses and the ACP registry's agents to add (no terminal
 * needed). Escape, the back button, a pick or a chat the host shows (its New Chat, a session a
 * command opened) closes any. The
 * page opens on a new chat; the history is where earlier ones are found.
 */
import type { Route, Screen, SessionRow, ViewState } from '@localix-code/contracts'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import type { KeyboardEvent, ReactNode } from 'react'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'

import { CrumbPath } from '../controls/crumb-path.tsx'
import type { CrumbStep } from '../controls/crumb-path.tsx'
import { AccountFoot } from './account-foot.tsx'
import { SettingsPage } from './settings-page.tsx'
import { askSettingsFor } from './settings-at.ts'
import { PanelHeadContext, type PanelHead } from './panel-head.tsx'
import type { AskedScreen } from '../host.tsx'
import { useHost } from '../host.tsx'
import { denies } from '../lib/session-facts.ts'
import { SessionList } from './session-list.tsx'
import { touchFirst } from '../lib/caret.ts'
import { useSlots } from '../slots.tsx'
import type { AppPage, HostPlaces } from '../slots.tsx'
import { useMarkAncestors } from '../lib/mark-ancestors.ts'

/** Which panel is over the screen: the chat history, or Settings on the section asked for. */
type Shown = 'chats' | 'settings'

/** What each screen a host asks for is: the chats, or Settings on the section it names. */
const ASKED_FOR: { readonly [S in Screen]: Asked } = {
  history: 'chats',
  settings: 'settings',
  agents: 'agents',
  usage: 'usage',
  daemon: 'daemon',
}

/** A way in: the chats, or one of the app's pages. */
type Asked = 'chats' | AppPage

/** The panel a way in opens over the screen, Settings asked for its section first. Asked once:
 *  a second ask of Settings would take the first's step back (`settings-at.ts`). */
function panelFor(asked: Asked): Shown {
  if (asked === 'chats') return 'chats'
  askSettingsFor(asked)
  return 'settings'
}

/** Each panel's title and the name its close button says. */
const PANELS: {
  readonly [S in Shown]: { readonly title: string; readonly label: string; readonly close: string }
} = {
  chats: { title: 'Sessions', label: 'Session history', close: 'Close history' },
  settings: { title: 'Settings', label: 'Settings', close: 'Close settings' },
}

interface History {
  readonly toggle: () => void
  readonly showUsage: () => void
  readonly showAgents: () => void
  readonly showComputer: () => void
}

const HistoryContext = createContext<History | null>(null)

function useHistory(): History {
  const history = useContext(HistoryContext)
  if (!history) throw new Error('useHistory: drawn outside the app')
  return history
}

/** Opens or closes the history, for a control on a page (the new chat's start page). */
export function useHistoryToggle(): () => void {
  return useHistory().toggle
}

/** Opens the usage panel; none where no panels are drawn (a part drawn alone). */
export function useShowUsage(): (() => void) | null {
  return useContext(HistoryContext)?.showUsage ?? null
}

/** Opens the agents panel; none where no panels are drawn (a part drawn alone). */
export function useShowAgents(): (() => void) | null {
  return useContext(HistoryContext)?.showAgents ?? null
}

/** Opens Settings on the page of the computer the window runs on (This Computer); none where no
 *  panels are drawn (a workspace, whose Settings follows the window's route alone). */
export function useShowThisComputer(): (() => void) | null {
  return useContext(HistoryContext)?.showComputer ?? null
}

interface PanelProps {
  readonly shown: Shown
  readonly state: ViewState
  readonly close: () => void
}

/** A panel's content, the same in the ui's own frame and in a host's (`Slots.panel`). */
function PanelBody({ shown, state, close }: PanelProps) {
  const host = useHost()
  const folders = useMemo(() => state.workspace.folders.map((f) => f.path), [state.workspace])
  const open = (row: SessionRow) => {
    close()
    host.navigate({ kind: 'session', session: row.id })
  }
  const start = denies(state, 'sessions.start')
    ? null
    : () => {
        close()
        host.navigate({ kind: 'home' })
      }
  return (
    <>
      {shown === 'settings' ? <SettingsPage state={state} /> : null}
      {shown === 'chats' ? (
        <SessionList
          rows={state.sessions}
          listing={state.listing}
          harnesses={state.connection.harnesses}
          folders={folders}
          open={open}
          start={start}
        />
      ) : null}
    </>
  )
}

/** Where the panel stands: itself, then each page down to the one shown; a step above the last
 *  goes back to it by the back of the step under it. */
function panelPath(shown: Shown, path: readonly PanelHead[]): CrumbStep[] {
  const titles = [PANELS[shown].title, ...path.map((step) => step.title)]
  return titles.map((label, at) => ({
    key: at === 0 ? shown : `page-${at}`,
    label,
    go: path[at]?.back ?? null,
  }))
}

function Panel({ shown, state, close }: PanelProps) {
  const still = useReducedMotion() ?? false
  const box = useRef<HTMLDivElement>(null)
  const [path, setPath] = useState<readonly PanelHead[]>([])
  const back = path.at(-1)?.back ?? close
  useEffect(() => {
    const field = box.current?.querySelector('input')
    if (field && !touchFirst()) field.focus({ preventScroll: true })
    else box.current?.focus({ preventScroll: true })
  }, [])
  // What the panel covers is put away while it is open (`history.css`, `[data-covered]`).
  useMarkAncestors(box, { selector: '.lx-app', attribute: 'data-covered' })
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    const field = event.target instanceof HTMLInputElement ? event.target : null
    if (field?.value) return
    event.stopPropagation()
    back()
  }
  return (
    <motion.div
      ref={box}
      className="lx-history"
      role="dialog"
      aria-label={PANELS[shown].label}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      initial={{ opacity: 0, x: still ? 0 : 12 }}
      animate={{ opacity: 1, x: 0, transition: { duration: 0.18, ease: [0.22, 1, 0.36, 1] } }}
      exit={{ opacity: 0, x: still ? 0 : 8, transition: { duration: 0.12, ease: [0.4, 0, 1, 1] } }}
    >
      <header className="lx-header">
        <CrumbPath
          steps={panelPath(shown, path)}
          back={back}
          backLabel={path.length > 0 ? 'Back' : PANELS[shown].close}
          label="Where this panel stands"
        />
      </header>
      <div className="lx-home lx-history-list">
        <PanelHeadContext.Provider value={setPath}>
          <PanelBody shown={shown} state={state} close={close} />
        </PanelHeadContext.Provider>
      </div>
      {shown === 'chats' ? <AccountFoot account={state.account} /> : null}
    </motion.div>
  )
}

/**
 * The panels in a host's own frame when it gives one (`Slots.panel`, the phone's sheet), else in
 * the ui's: the last panel shown stays in the host's frame while it closes.
 */
function Panels(props: {
  readonly shown: Shown | null
  readonly state: ViewState
  readonly close: () => void
}) {
  const frame = useSlots().panel
  const last = useRef<Shown>('chats')
  if (props.shown !== null) last.current = props.shown
  if (frame) {
    const kind = last.current
    const body = (
      <>
        <PanelBody shown={kind} state={props.state} close={props.close} />
        {kind === 'chats' ? <AccountFoot account={props.state.account} /> : null}
      </>
    )
    return frame({
      open: props.shown !== null,
      title: PANELS[kind].title,
      close: props.close,
      body,
    })
  }
  return (
    <AnimatePresence>
      {props.shown ? (
        <Panel key={props.shown} shown={props.shown} state={props.state} close={props.close} />
      ) : null}
    </AnimatePresence>
  )
}

/** `asked` sent to the host's own place for it, when it has one: true when it went there. */
function elsewhere(places: HostPlaces | null, asked: Asked): boolean {
  if (places === null) return false
  if (asked === 'chats') places.chats()
  else places.page(asked)
  return true
}

/** Holds whether the history is open and draws it over whatever the page shows. */
export function HistoryProvider(props: {
  readonly state: ViewState
  /** What the screen shows: each new one, a new chat as well, takes the place of a panel. */
  readonly route: Route
  /** A screen the host asked to show, drawn with the route: shown after the route shuts a panel. */
  readonly asked?: AskedScreen | null
  readonly children: ReactNode
}) {
  const host = useHost()
  const places = useSlots().places ?? null
  // The panel over the screen.
  const [shown, set] = useState<Shown | null>(null)
  // A way in goes to the host's place for it, else opens its panel; each asks Settings once.
  const setShown = useCallback(
    (asked: Asked) => {
      if (!elsewhere(places, asked)) set(panelFor(asked))
    },
    [places],
  )
  const close = useCallback(() => set(null), [])
  useEffect(close, [props.route, close])
  // After the route's close, in the same pass: the ask that came with it stands.
  const asked = props.asked ?? null
  useEffect(() => {
    if (asked !== null) setShown(ASKED_FOR[asked.screen])
  }, [asked?.n, asked?.screen, setShown])
  const toggle = useCallback(() => {
    if (!elsewhere(places, 'chats')) set((now) => (now === 'chats' ? null : 'chats'))
  }, [places])
  const showUsage = useCallback(() => setShown('usage'), [setShown])
  const showAgents = useCallback(() => setShown('agents'), [setShown])
  const showComputer = useCallback(() => setShown('daemon'), [setShown])
  // The host's actions (VS Code's title bar and commands, the app's menu) ask for one by `show`.
  useEffect(
    () =>
      host.listen((signal) =>
        'screen' in signal ? setShown(ASKED_FOR[signal.screen]) : undefined,
      ),
    [host, setShown],
  )
  const value = useMemo(
    () => ({ toggle, showUsage, showAgents, showComputer }),
    [toggle, showUsage, showAgents, showComputer],
  )
  return (
    <HistoryContext.Provider value={value}>
      {props.children}
      <Panels shown={shown} state={props.state} close={close} />
    </HistoryContext.Provider>
  )
}
