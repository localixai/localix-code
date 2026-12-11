/**
 * What is in front of a workspace too narrow for every pane (`panes.ts`): in one pane, the chat
 * or a document, the chat until a document is opened and again when a chat is chosen; the side
 * where it does not fit, over the panes as its host asks, shut by any pick. And the terminals of a work session: localixd's
 * list read once it answers, one gone from it leaving the session, one asked for joining it.
 */
import { useEffect, useRef, useState } from 'react'

import { fit as fitTerminal, keptFont as terminalFont } from '../terminals/terminal-pad.ts'
import type { PageStore } from '../page/store.ts'
import type { useWorkDocs } from './docs-store.ts'
import type { Doc } from './docs.ts'
import { docKey, terminalOf } from './docs.ts'
import { usePageSnapshot } from './snapshot.ts'

export type Work = ReturnType<typeof useWorkDocs>

export interface Front {
  readonly chatFront: boolean
  readonly showChat: () => void
  /** A document opened or shown: it comes in front. */
  readonly open: (doc: Doc) => void
  readonly show: (key: string) => void
  /** A terminal opened by localixd for this session: it comes in front too. */
  readonly toDoc: () => void
}

export function useFront(work: Work, chat: string, shut: () => void): Front {
  const [chatFront, setChatFront] = useState(true)
  const lastChat = useRef(chat)
  useEffect(() => {
    if (chat === lastChat.current) return
    lastChat.current = chat
    setChatFront(true)
  }, [chat])
  const toDoc = () => {
    setChatFront(false)
    shut()
  }
  return {
    chatFront,
    showChat: () => setChatFront(true),
    open: (doc) => {
      work.open(doc)
      toDoc()
    },
    show: (key) => {
      work.show(key)
      toDoc()
    },
    toDoc,
  }
}

/** What the workspace does with its terminals. */
export interface Terminals {
  /** The foot's Terminal: the session's own brought in front, else a new one in the project. */
  readonly show: () => void
  /** New Terminal: another shell in the project, beside those the session has. */
  readonly add: () => void
}

export function useTerminals(
  store: PageStore,
  work: Work,
  folder: string,
  front: Front,
): Terminals {
  const { view } = usePageSnapshot(store)
  const ready = view.connection.phase === 'ready'
  useEffect(() => {
    if (ready) store.host.post({ type: 'term.list' })
  }, [store, ready])
  const { list, shown } = view.terminals
  const { keepTerminals, open } = work
  useEffect(() => {
    if (list !== null) keepTerminals(new Set(list.map((entry) => entry.id)))
  }, [list, keepTerminals])
  const asked = useRef(false)
  const shownId = shown !== null && 'id' in shown.state ? shown.state.id : null
  const { toDoc } = front
  useEffect(() => {
    if (!asked.current || shownId === null) return
    asked.current = false
    open({ kind: 'terminal', id: shownId })
    toDoc()
  }, [shownId, open, toDoc])
  const add = () => {
    asked.current = true
    store.host.post({ type: 'term.new', cwd: folder, ...fitTerminal(800, 480, terminalFont()) })
  }
  const show = () => {
    const own = work.docs.docs.find((doc) => terminalOf(doc) !== null)
    if (own === undefined) add()
    else front.show(docKey(own))
  }
  return { show, add }
}

const NO_OVER = { open: false, set: (_open: boolean) => undefined }

/**
 * The side over the panes as the host keeps it: shut once it fits beside them again, and when a
 * chat is chosen in it.
 */
export function useOver(
  given: { readonly open: boolean; readonly set: (open: boolean) => void } | undefined,
  fits: boolean,
  chat: string,
) {
  const { open, set } = given ?? NO_OVER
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
