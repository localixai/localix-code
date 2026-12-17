/**
 * The chat's find row, the one the window's Find reaches: the terminal's row
 * (`terminals/terminal-find.tsx`) over the conversation, read from the top, so Return goes to the
 * match below. What is found is the conversation's words (`.lx-log`); the count follows as an
 * answer streams in, its matches looked for again once a frame at most; closing gives the keys back
 * to where they were. Find (⌘F), Find Next (⌘G) and Find Previous (⇧⌘G) reach it while the keys are
 * in the chat (`lib/finders.ts`).
 */
import type { TerminalFindStep } from '@localix-code/contracts'
import type { RefObject } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { useFinder } from '../lib/finders.ts'
import { TerminalFind } from '../terminals/terminal-find.tsx'
import type { Found } from './chat-find.ts'
import { ChatFind, pageLights } from './chat-find.ts'

const NOTHING: Found = { at: -1, of: 0 }

/** What each step of the row does to the chat's find (LS-TYPE-3). */
type StepTable = {
  readonly [K in TerminalFindStep['type']]: (asked: Extract<TerminalFindStep, { type: K }>) => Found
}

/** The match shown in view: scrolled to the middle unless it is in sight already. */
function bringIn(chat: RefObject<HTMLElement | null>, range: Range): void {
  const box = chat.current?.querySelector('.lx-scroller')?.getBoundingClientRect()
  const rect = range.getBoundingClientRect()
  if (box !== undefined && rect.top >= box.top && rect.bottom <= box.bottom) return
  range.startContainer.parentElement?.scrollIntoView({ block: 'center' })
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

/** The row over the chat `chat` holds, while it is open; the window's find keys reach it. */
export function ChatFindRow({
  chat,
  session,
}: {
  readonly chat: RefObject<HTMLElement | null>
  readonly session?: string | undefined
}) {
  const [open, setOpen] = useState(false)
  const [found, setFound] = useState(NOTHING)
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
  const [finds, findAgain] = useState(0)
  const show = () => {
    if (!open) before.current = document.activeElement
    setOpen(true)
    findAgain((times) => times + 1)
  }
  // Each Find selects the query to type over, the row drawn first.
  useEffect(() => {
    if (open) field.current?.select()
  }, [open, finds])
  const close = () => {
    setOpen(false)
    find.clear()
    setFound(NOTHING)
    const back = before.current
    if (back instanceof HTMLElement && back.isConnected) back.focus()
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
    query: (asked) => find.step({ text: asked.text, matchCase: asked.case }),
    next: () => find.step(null, true),
    previous: () => find.step(null, false),
    close: () => find.step({ text: '', matchCase: false }),
  }
  const step = (asked: TerminalFindStep) =>
    setFound((steps[asked.type] as (asked: TerminalFindStep) => Found)(asked))
  if (!open) return null
  return (
    <TerminalFind
      found={found.of === 0 ? { at: 0, total: 0 } : { at: found.at + 1, total: found.of }}
      step={step}
      close={close}
      field={field}
      label="Find in the chat"
      returnGoes="below"
      place="over"
    />
  )
}
