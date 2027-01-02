/**
 * What is in front of a workspace too narrow for every pane (`panes.ts`): in one pane, the chat
 * or a document, the chat until a document is opened and again when a chat is chosen; the side
 * where it does not fit, over the panes as its host asks, shut by any pick. And the terminals of a work session: localixd's
 * list as the core keeps it (listed and followed on each connection), one gone from it leaving the session, one asked for joining it.
 */
import type { Route } from '@localix-code/contracts'
import { MAIN_PANE, shownIn } from '@localix-code/contracts'
import { useCallback, useEffect, useRef, useState } from 'react'

import { initialTerminalSize, keptFont as terminalFont } from '../terminals/terminal-pad.ts'
import { showToast } from '../toast/store.ts'
import { callGoesOn } from '../voice/call.ts'
import type { PageStore } from '../page/store.ts'
import type { Placed } from './asked-terminals.ts'
import { useAskedTerminals } from './asked-terminals.ts'
import type { useWorkDocs } from './docs-store.ts'
import type { Doc, WorkDocs } from './docs.ts'
import { docKey, opened, terminalOf } from './docs.ts'
import { useLooking } from './looking.ts'
import { splitBeside } from './splits.ts'
import { usePageSelector } from './snapshot.ts'

export type Work = ReturnType<typeof useWorkDocs>

export interface Front {
  readonly chatFront: boolean
  readonly chatOpen: boolean
  readonly closeChat: () => void
  readonly showChat: () => void
  /** A document opened or shown: it comes in front. */
  readonly open: (doc: Doc) => void
  readonly show: (key: string) => void
  /** A terminal opened by localixd for this session: it comes in front too. */
  readonly toDoc: () => void
  /** The document in front steps behind the chat, the side left as it is (a phone's sheet shut
   *  over the drawer it was opened from). */
  readonly toChat: () => void
}

interface FrontState {
  readonly chatOpen: boolean
  readonly chatFront: boolean
}

const DEFAULT_FRONT: FrontState = { chatOpen: true, chatFront: true }

/**
 * What is in front, and how it changes. `shut` puts away the side over the panes; a document that
 * comes in front shuts it too unless `docsOver` (a phone, whose document is a sheet over the
 * drawer it came from). Going to a session brings its chat open and in front.
 */
export function useFront(work: Work, route: Route, shut: () => void, docsOver = false): Front {
  const [state, setState] = useState<FrontState>(DEFAULT_FRONT)
  const [lastRoute, setLastRoute] = useState(route)
  const [lastSession, setLastSession] = useState(work.session)

  let shown = state
  const switched = route !== lastRoute || work.session !== lastSession
  if (switched) {
    // Navigating to a session always brings its chat open and in front; split documents beside it
    // stay open via `work.docs`.
    setLastRoute(route)
    setLastSession(work.session)
    setState(DEFAULT_FRONT)
    shown = DEFAULT_FRONT
  }

  const toDoc = () => {
    setState({ chatOpen: shown.chatOpen, chatFront: false })
    if (!docsOver) shut()
  }
  return {
    chatOpen: shown.chatOpen,
    chatFront: shown.chatFront,
    closeChat: () => setState({ chatOpen: false, chatFront: false }),
    showChat: () => {
      setState({ chatOpen: true, chatFront: true })
      shut()
    },
    open: (doc) => {
      work.open(doc)
      toDoc()
    },
    show: (key) => {
      work.show(key)
      toDoc()
    },
    toDoc,
    toChat: () => setState({ chatOpen: true, chatFront: true }),
  }
}

/** Starts a new session: the new chat's route, its chat in front and the keys in its field. */
export function startSession(store: PageStore, front: Pick<Front, 'showChat'>): void {
  callGoesOn()
  store.host.navigate({ kind: 'home' })
  front.showChat()
  store.receive({ type: 'focus' })
}

/** What the workspace does with its terminals. */
export interface Terminals {
  readonly adding: boolean
  readonly failure: string | null
  /** The foot's Terminal: the session's own brought in front, else a shell of the project no
   *  session has open, else a new one in the project. */
  readonly show: () => void
  /** New Terminal: another shell in the project, beside those the session has. */
  readonly add: () => void
  /** New Terminal Here: another shell in `cwd`, a folder of the project. */
  readonly addIn: (cwd: string) => void
  /**
   * Split Right (`across`) or Split Down: a new shell beside the pane in use, in its tab, opened
   * where the terminal beside is (else in the project).
   */
  readonly addBeside: (beside: string, across: boolean) => void
  /** While a terminal asked for is said to be off on this device (`shell-off.tsx`): its close. */
  readonly shellOff: (() => void) | null
}

/** Places a newly started terminal into the session that requested it; returns true when shown now. */
function placeTerminal(doc: Doc, placed: Placed, work: Work, front: Front): boolean {
  const { split } = placed
  const attach = (now: WorkDocs) =>
    split === null
      ? opened(now, doc)
      : splitBeside(now, split.beside, doc, { across: split.across })
  if (placed.session !== work.session) {
    work.changeIn(placed.session, attach)
    return false
  }
  if (split === null) front.open(doc)
  else {
    work.change(attach)
    front.toDoc()
  }
  return true
}

export function useTerminals(
  store: PageStore,
  work: Work,
  folder: string,
  front: Front,
): Terminals {
  // The terminals and the connection alone: the workspace that asks this is not drawn again by a
  // word streamed into a chat.
  const view = usePageSelector(store, (snap) => ({
    terminals: snap.view.terminals,
    connection: snap.view.connection,
  }))
  const ready = view.connection.phase === 'ready'
  // The core lists the terminals as each connection is made, and follows them: none asked here.
  useLooking(store)
  const { list } = view.terminals
  const shown = shownIn(view.terminals, MAIN_PANE)
  const { keepTerminals } = work
  useEffect(() => {
    if (list !== null) keepTerminals(new Set(list.map((entry) => entry.id)))
  }, [list, keepTerminals])
  // The machine's grant for this device names no shell: a terminal asked for says so instead.
  const shellOff = view.connection.denied.includes('terminals.shell')
  const [explaining, explain] = useState(false)
  const { host } = store
  const hide = useCallback((pane: string) => host.post({ type: 'term.hide', pane }), [host])
  // A new shell is opened in the session that requested it (`placed.session`), never leaking into
  // another session if the user switched before localixd answered (`asked-terminals.ts`).
  const asked = useAskedTerminals(
    view.terminals,
    (id, placed) => placeTerminal({ kind: 'terminal', id }, placed, work, front),
    hide,
  )
  const ask = (cwd: string, split: Placed['split']) => {
    if (shellOff) return explain(true)
    if (!ready) return showToast('The computer is not connected yet', 'error')
    const size = initialTerminalSize(terminalFont())
    const placed: Placed = { session: work.session, split }
    asked.ask(placed, (pane) => host.post({ type: 'term.new', pane, cwd, ...size }))
  }
  const addIn = (cwd: string) => ask(cwd, null)
  const add = () => addIn(folder)
  const addBeside = (beside: string, across: boolean) => {
    const doc = work.docs.docs.find((each) => docKey(each) === beside)
    const id = doc === undefined ? null : terminalOf(doc)
    const cwd = list?.find((entry) => entry.id === id)?.cwd ?? folder
    ask(cwd, { beside, across })
  }
  const show = () => {
    const own = work.docs.docs.find((doc) => terminalOf(doc) !== null)
    if (own !== undefined) return front.show(docKey(own))
    // A shell of the project that runs with no session showing it is taken before another opens.
    const left = list?.find(
      (entry) => entry.end === null && entry.cwd === folder && !work.held(entry.id),
    )
    if (left === undefined) add()
    else front.open({ kind: 'terminal', id: left.id })
  }
  return {
    show,
    add,
    addIn,
    addBeside,
    adding: asked.adding,
    failure: shown?.state.at === 'failed' ? shown.state.why : null,
    shellOff: explaining ? () => explain(false) : null,
  }
}

/**
 * The side over the panes as the host keeps it: shut once it fits beside them again, and when a
 * chat is chosen in it.
 */
export function useOver(
  given: { readonly open: boolean; readonly set: (open: boolean) => void } | undefined,
  fits: boolean,
  chat: string,
) {
  const [local, setLocal] = useState(false)
  const { open, set } = given ?? { open: local, set: setLocal }
  useEffect(() => {
    if (fits && open) set(false)
  }, [fits, open, set])
  const lastChat = useRef(chat)
  useEffect(() => {
    if (chat === lastChat.current) return
    lastChat.current = chat
    set(false)
  }, [chat, set])
  return { open: open && !fits, set, close: () => set(false) }
}
