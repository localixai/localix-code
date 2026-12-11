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
import { AgentsPanel } from './agents-panel.tsx'
import { DaemonPanel } from './daemon-panel.tsx'
import { Page } from './daemon-rows.tsx'
import { PanelHeadContext, type PanelHead } from './panel-head.tsx'
import type { AskedScreen } from '../host.tsx'
import { useHost } from '../host.tsx'
import { denies } from '../lib/session-facts.ts'
import { PlanUsageBlock } from './plan-usage.tsx'
import { SessionList } from './session-list.tsx'
import { touchFirst } from '../lib/caret.ts'
import { useSlots } from '../slots.tsx'

/** Which panel is over the screen. */
type Shown = 'chats' | 'usage' | 'agents' | 'daemon'

/** The panel each screen a host asks for opens. */
const SHOWN_FOR: { readonly [S in Screen]: Shown } = {
  history: 'chats',
  agents: 'agents',
  usage: 'usage',
  daemon: 'daemon',
}

/** Each panel's title and the name its back button says. */
const PANELS: {
  readonly [S in Shown]: { readonly title: string; readonly label: string; readonly close: string }
} = {
  chats: { title: 'Chats', label: 'Chat history', close: 'Close history' },
  usage: { title: 'Usage', label: 'Usage', close: 'Close usage' },
  agents: { title: 'Agents', label: 'Agents', close: 'Close agents' },
  daemon: { title: 'localixd', label: 'localixd', close: 'Close localixd' },
}

interface History {
  readonly toggle: () => void
  readonly showUsage: () => void
  readonly showAgents: () => void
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

/**
 * Every harness's plan usage, or the one quiet line of an empty place (the block says which).
 * Opening it asks localixd to read the figures again and each harness which account it uses.
 */
function Usage({ state }: { readonly state: ViewState }) {
  const host = useHost()
  useEffect(() => {
    host.post({ type: 'usage.refresh' })
  }, [host])
  return (
    <PlanUsageBlock
      limits={state.limits}
      harnesses={state.connection.harnesses}
      accounts={state.agents.accounts}
    />
  )
}

interface PanelProps {
  readonly shown: Shown
  readonly state: ViewState
  readonly close: () => void
  /** Moves to another panel, one step deeper: the localixd panel's ways into the agents and the
   *  usage. */
  readonly go: (shown: Shown) => void
  /** The panel this one was opened from, and the way back to it; none for one opened alone. */
  readonly up: Up | null
}

/** The panel a panel was opened from: the first step of its path, and Back's way. */
interface Up {
  readonly title: string
  readonly back: () => void
}

/** A panel's content, the same in the ui's own frame and in a host's (`Slots.panel`). */
function PanelBody({ shown, state, close, go }: Omit<PanelProps, 'up'>) {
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
      {shown === 'usage' ? <Usage state={state} /> : null}
      {shown === 'agents' ? <AgentsPanel state={state} /> : null}
      {shown === 'daemon' ? (
        <DaemonPanel state={state} showAgents={() => go('agents')} showUsage={() => go('usage')} />
      ) : null}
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

/** Where the panel stands: the panel it came from, itself, and the page shown inside it. */
function panelPath(shown: Shown, up: Up | null, page: PanelHead | null): CrumbStep[] {
  const steps: CrumbStep[] = up ? [{ key: 'up', label: up.title, go: up.back }] : []
  steps.push({ key: shown, label: PANELS[shown].title, go: page ? page.back : null })
  if (page) steps.push({ key: 'page', label: page.title, go: null })
  return steps
}

function Panel({ shown, state, close, go, up }: PanelProps) {
  const still = useReducedMotion() ?? false
  const box = useRef<HTMLDivElement>(null)
  const [page, setPage] = useState<PanelHead | null>(null)
  const back = page ? page.back : (up?.back ?? close)
  useEffect(() => {
    const field = box.current?.querySelector('input')
    if (field && !touchFirst()) field.focus({ preventScroll: true })
    else box.current?.focus({ preventScroll: true })
  }, [])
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
          steps={panelPath(shown, up, page)}
          back={back}
          backLabel={page || up ? 'Back' : PANELS[shown].close}
          label="Where this panel stands"
        />
      </header>
      <div className="lx-home lx-history-list">
        <PanelHeadContext.Provider value={setPage}>
          <PanelBody shown={shown} state={state} close={close} go={go} />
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
  readonly go: (shown: Shown) => void
  readonly up: Up | null
}) {
  const frame = useSlots().panel
  const last = useRef<Shown>('chats')
  if (props.shown !== null) last.current = props.shown
  if (frame) {
    const kind = last.current
    const body = (
      <>
        <PanelBody shown={kind} state={props.state} close={props.close} go={props.go} />
        {kind === 'chats' ? <AccountFoot account={props.state.account} /> : null}
      </>
    )
    return frame({
      open: props.shown !== null,
      title: PANELS[kind].title,
      close: props.close,
      // A host's frame has no head of the ui's: a panel opened from another draws its Back.
      body: props.up ? (
        <Page title={PANELS[kind].title} back={props.up.back}>
          {body}
        </Page>
      ) : (
        body
      ),
    })
  }
  return (
    <AnimatePresence>
      {props.shown ? (
        <Panel
          key={props.shown}
          shown={props.shown}
          state={props.state}
          close={props.close}
          go={props.go}
          up={props.up}
        />
      ) : null}
    </AnimatePresence>
  )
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
  // The panel over the screen, and the one it was opened from (the localixd panel, for the agents
  // and the usage it opens), which Back comes back to.
  const [{ shown, from }, set] = useState<{ shown: Shown | null; from: Shown | null }>({
    shown: null,
    from: null,
  })
  const setShown = useCallback((next: Shown | null) => set({ shown: next, from: null }), [])
  const close = useCallback(() => setShown(null), [setShown])
  useEffect(close, [props.route, close])
  // After the route's close, in the same pass: the ask that came with it stands.
  const asked = props.asked ?? null
  useEffect(() => {
    if (asked !== null) setShown(SHOWN_FOR[asked.screen])
  }, [asked?.n, asked?.screen, setShown])
  const toggle = useCallback(
    () => set((now) => ({ shown: now.shown === 'chats' ? null : 'chats', from: null })),
    [],
  )
  const showUsage = useCallback(() => setShown('usage'), [setShown])
  const showAgents = useCallback(() => setShown('agents'), [setShown])
  const go = useCallback((next: Shown) => set((now) => ({ shown: next, from: now.shown })), [])
  const back = useCallback(() => set((now) => ({ shown: now.from, from: null })), [])
  // The host's actions (VS Code's title bar and commands, the app's menu) ask for one by `show`.
  useEffect(
    () =>
      host.listen((signal) =>
        'screen' in signal ? setShown(SHOWN_FOR[signal.screen]) : undefined,
      ),
    [host, setShown],
  )
  const value = useMemo(() => ({ toggle, showUsage, showAgents }), [toggle, showUsage, showAgents])
  return (
    <HistoryContext.Provider value={value}>
      {props.children}
      <Panels
        shown={shown}
        state={props.state}
        close={close}
        go={go}
        up={from ? { title: PANELS[from].title, back } : null}
      />
    </HistoryContext.Provider>
  )
}
