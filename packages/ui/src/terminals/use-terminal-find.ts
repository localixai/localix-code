/**
 * Whether a terminal's find row is open, and its keys (`find-keys.ts`) caught before the terminal
 * takes them, so ⌘F opens the row rather than reaching the program. Closing it ends the find on
 * the daemon and gives the keys back to the terminal; another terminal shown starts with none,
 * since the daemon's find belongs to the terminal it was on.
 */
import type { Intent, TerminalFindStep } from '@localix-code/contracts'
import type { KeyboardEvent, RefObject } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { onMac } from '../workspace/key-table.ts'
import { useFinder } from '../lib/finders.ts'
import { findKeyOf } from './find-keys.ts'

export function useTerminalFind(
  post: (intent: Intent) => void,
  id: string | null,
  terminal: RefObject<HTMLTextAreaElement | null>,
  place: RefObject<HTMLElement | null>,
) {
  const field = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const step = useCallback(
    (asked: TerminalFindStep) => post({ type: 'term.find', find: asked }),
    [post],
  )
  useEffect(() => setOpen(false), [id])
  useEffect(() => {
    if (open) field.current?.select()
  }, [open])
  const close = () => {
    setOpen(false)
    step({ type: 'close' })
    terminal.current?.focus()
  }
  const toggle = () => (open ? close() : setOpen(true))
  // The window's Find, Find Next and Find Previous, while the keys are in this terminal.
  useFinder(place, {
    open: () => (open ? field.current?.select() : setOpen(true)),
    step: (back) => (open ? step({ type: back ? 'previous' : 'next' }) : undefined),
  })
  const onKeyDownCapture = (event: KeyboardEvent) => {
    const asked = findKeyOf(event, onMac())
    if (asked === null) return
    event.preventDefault()
    event.stopPropagation()
    if (asked === 'open') {
      if (open) field.current?.select()
      else setOpen(true)
    } else if (open) step({ type: asked })
  }
  return { open, field, step, close, toggle, onKeyDownCapture }
}
