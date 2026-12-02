/**
 * The chat history: the view's History action (the host's `show`) or the new chat's start page
 * opens the session list as a panel over the screen (plan usage of every harness on top, then
 * search, this workspace or every folder, grouped by day), and picking a chat routes to it.
 * Escape, the back button or a pick closes it. The page opens on a new chat; the history is
 * where earlier ones are found.
 */
import type { SessionRow, ViewState } from '@localix-code/contracts'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import type { KeyboardEvent, ReactNode } from 'react'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'

import { IconButton } from '../controls/button.tsx'
import { useHost } from '../host.tsx'
import { denies } from '../lib/session-facts.ts'
import { PlanUsageBlock } from './plan-usage.tsx'
import { SessionList } from './session-list.tsx'

interface History {
  readonly open: boolean
  readonly toggle: () => void
  readonly close: () => void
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

function Panel({ state, close }: { readonly state: ViewState; readonly close: () => void }) {
  const host = useHost()
  const still = useReducedMotion() ?? false
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const field = box.current?.querySelector('input')
    if (field) field.focus({ preventScroll: true })
    else box.current?.focus({ preventScroll: true })
  }, [])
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
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    const field = event.target instanceof HTMLInputElement ? event.target : null
    if (field?.value) return
    event.stopPropagation()
    close()
  }
  return (
    <motion.div
      ref={box}
      className="lx-history"
      role="dialog"
      aria-label="Chat history"
      tabIndex={-1}
      onKeyDown={onKeyDown}
      initial={{ opacity: 0, x: still ? 0 : 12 }}
      animate={{ opacity: 1, x: 0, transition: { duration: 0.18, ease: [0.22, 1, 0.36, 1] } }}
      exit={{ opacity: 0, x: still ? 0 : 8, transition: { duration: 0.12, ease: [0.4, 0, 1, 1] } }}
    >
      <header className="lx-header">
        <IconButton icon="back" label="Close history" onClick={close} />
        <h1 className="lx-title lx-history-title">Chats</h1>
      </header>
      <div className="lx-home lx-history-list">
        <PlanUsageBlock limits={state.limits} harnesses={state.connection.harnesses} />
        <SessionList
          rows={state.sessions}
          listing={state.listing}
          harnesses={state.connection.harnesses}
          folders={folders}
          open={open}
          start={start}
        />
      </div>
    </motion.div>
  )
}

/** Holds whether the history is open and draws it over whatever the page shows. */
export function HistoryProvider(props: {
  readonly state: ViewState
  readonly children: ReactNode
}) {
  const host = useHost()
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const toggle = useCallback(() => setOpen((value) => !value), [])
  // The view's own History action (VS Code's title bar) asks for it by `show`.
  useEffect(() => host.listen((signal) => ('screen' in signal ? setOpen(true) : undefined)), [host])
  const value = useMemo(() => ({ open, toggle, close }), [open, toggle, close])
  return (
    <HistoryContext.Provider value={value}>
      {props.children}
      <AnimatePresence>{open ? <Panel state={props.state} close={close} /> : null}</AnimatePresence>
    </HistoryContext.Provider>
  )
}
