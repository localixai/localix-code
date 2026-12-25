/**
 * The chat's find row, the one the window's Find reaches: the terminal's row
 * (`terminals/terminal-find.tsx`) over the conversation, read from the top, so Return goes to the
 * match below. What is found is the conversation's words (`.lx-log`); the count follows as an
 * answer streams in, its matches looked for again once a frame at most. A long chat draws its
 * newest rows alone (`row-window.ts`), so a query has them all drawn (`search`) before it is looked
 * for. Closing gives the keys back to where they were. Find (⌘F), Find Next (⌘G) and Find Previous
 * (⇧⌘G) reach it while the keys are in the chat (`lib/finders.ts`).
 */
import { giveBack } from '../lib/caret.ts'
import type { PageStore } from '../page/store.ts'
import { useFindOlder } from './find-older.ts'
import type { TerminalFindStep } from '@localix-code/contracts'
import type { RefObject } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

import { useFinder } from '../lib/finders.ts'
import { TerminalFind } from '../terminals/terminal-find.tsx'
import type { Found } from './chat-find.ts'
import { ChatFind, pageLights } from './chat-find.ts'
import { stay } from './use-follow.ts'

const NOTHING: Found = { at: -1, of: 0 }

/** What each step of the row does to the chat's find (LS-TYPE-3). */
type StepTable = {
  readonly [K in TerminalFindStep['type']]: (asked: Extract<TerminalFindStep, { type: K }>) => Found
}

/** The match shown in view: scrolled to the middle unless it is in sight already. The chat stays at
 *  it: one that stood at its end would go back there as the rows drawn for the query are measured. */
function bringIn(chat: RefObject<HTMLElement | null>, range: Range): void {
  const scroller = chat.current?.querySelector('.lx-scroller')
  const box = scroller?.getBoundingClientRect()
  const rect = range.getBoundingClientRect()
  if (box === undefined || rect.top < box.top || rect.bottom > box.bottom)
    range.startContainer.parentElement?.scrollIntoView({ block: 'center' })
  if (scroller) stay(scroller)
}

/** Looks for the matches again as the conversation changes under the open row. */
function useAgain(
  chat: RefObject<HTMLElement | null>,
  open: boolean,
  session: string | undefined,
  again: () => void,
): void {
  const latest = useRef(again)
  latest.current = again
  useEffect(() => {
    const log = chat.current?.querySelector('.lx-log')
    if (!open || log === undefined || log === null) return undefined
    let frame = 0
    const watch = new MutationObserver(() => {
      if (frame !== 0) return
      frame = requestAnimationFrame(() => {
        frame = 0
        latest.current()
      })
    })
    watch.observe(log, { subtree: true, childList: true, characterData: true })
    return () => {
      watch.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [chat, open, session])
}

/** Each Find, told by the call it returns, selects the query to type over, the row drawn first. */
function useSelected(field: RefObject<HTMLInputElement | null>, open: boolean): () => void {
  const [finds, findAgain] = useState(0)
  useEffect(() => {
    if (open) field.current?.select()
  }, [field, open, finds])
  return () => findAgain((times) => times + 1)
}

/** What is looked for, by the row's steps: words for a query, none once it closes. */
const queryOf = (asked: TerminalFindStep, now: string): string =>
  'text' in asked ? asked.text : ENDS[asked.type] === true ? '' : now
const ENDS: { readonly [T in TerminalFindStep['type']]?: true } = { close: true }

/** The row over the chat `chat` holds, while it is open; the window's find keys reach it. */
export function ChatFindRow({
  chat,
  session,
  search,
  store,
}: {
  readonly chat: RefObject<HTMLElement | null>
  /** Told whether a query is looked for: while it is, the chat draws every row it holds. */
  readonly search: (on: boolean) => void
  readonly session?: string | undefined
  readonly store: PageStore
}) {
  const [open, setOpen] = useState(false)
  const [found, setFound] = useState(NOTHING)
  const [query, setQuery] = useState('')
  const none = useFindOlder(store, session, { query: open ? query : '', none: found.of === 0 })
  const field = useRef<HTMLInputElement>(null)
  const before = useRef<Element | null>(null)
  const find = useMemo(
    () =>
      new ChatFind(
        () => chat.current?.querySelector('.lx-log') ?? null,
        typeof window === 'undefined' ? null : pageLights(window),
        (range) => bringIn(chat, range),
      ),
    [chat],
  )
  const again = useSelected(field, open)
  const show = () => {
    if (!open) before.current = document.activeElement
    setOpen(true)
    again()
  }
  const close = () => {
    setOpen(false)
    search(false)
    find.clear()
    setFound(NOTHING)
    setQuery('')
    giveBack(before.current)
    before.current = null
  }
  useFinder(chat, {
    open: show,
    step: (back) => (open ? setFound(find.step(null, back)) : undefined),
  })
  useEffect(() => {
    if (!open) return
    setFound(find.again())
  }, [session, open, find])
  useAgain(chat, open, session, () => setFound(find.again()))
  // The row's `next` is the match above, as a terminal's newest first is.
  const steps: StepTable = {
    query: (asked) => {
      flushSync(() => search(true))
      return find.step({ text: asked.text, matchCase: asked.case })
    },
    next: () => find.step(null, true),
    previous: () => find.step(null, false),
    close: () => {
      search(false)
      return find.step({ text: '', matchCase: false })
    },
  }
  const step = (asked: TerminalFindStep) => {
    setQuery((now) => queryOf(asked, now))
    setFound((steps[asked.type] as (asked: TerminalFindStep) => Found)(asked))
  }
  if (!open) return null
  return (
    <TerminalFind
      found={{ at: found.of === 0 ? 0 : found.at + 1, total: found.of }}
      step={step}
      close={close}
      field={field}
      label="Find in the chat"
      none={none}
      returnGoes="below"
      place="over"
    />
  )
}
