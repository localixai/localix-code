/**
 * Pointer focus and clipboard interactions for a live terminal viewport: plain clicks/taps focus
 * the hidden typing field without disturbing text selection drags or long-press selection.
 */
import type {
  Intent,
  ShownTerminal,
  TerminalEntry,
  TerminalKey,
  TerminalScreen,
} from '@localix-code/contracts'
import type { MouseEvent, RefObject, TouchEvent } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'

import type { LinkBox } from '../page/link-leave.tsx'
import { askAboutLink } from '../page/link-leave.tsx'
import { useMaybeSessionScope } from '../session/session-context.tsx'
import { copyTerminalSelection, hasSelectionIn } from './terminal-copy.ts'
import type { TerminalLink, TerminalLinkTarget } from './terminal-links.ts'
import { cellAtPointer, findTerminalLink, markBox } from './terminal-links.ts'
import { ClipboardRefused, readClipboard } from '../lib/clipboard.ts'
import { showToast } from '../toast/store.ts'

/** A touch shorter and stiller than this is a tap that opens the keyboard; longer stays selection. */
const TAP = { ms: 400, px: 10 }

const onControl = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest('button') !== null

/** Checks whether `point` hits a clickable link or file path inside `body`'s terminal screen
 *  and opens it immediately; returns true when a link was opened. */
export function openTerminalLinkAt(
  body: HTMLElement | null,
  screen: TerminalScreen,
  links: TerminalLinksConfig | undefined,
  point: { readonly x: number; readonly y: number },
): boolean {
  if (body === null || links === undefined) return false
  const pre = body.querySelector<HTMLElement>('.lx-signin-screen')
  const measure = body.querySelector<HTMLElement>('.lx-term-measure')
  const cell = cellAtPointer(pre, measure, screen, point)
  if (cell === null) return false
  const hit = findTerminalLink(screen, cell, links.cwd)
  if (hit === null) return false
  const first = hit.marks[0]
  const box = first ? markBox(pre, measure, first) : null
  links.open(hit.target, box, false)
  return true
}

/** Focuses the hidden typing field on a plain tap/click without disrupting text selection drags
 *  or taps on terminal links/file paths. */
export function useBodyFocus(
  body: RefObject<HTMLDivElement | null>,
  field: RefObject<HTMLTextAreaElement | null>,
  running: boolean,
  /** Opens what a tap hit; true where it did. */
  onTapAt: (point: { readonly x: number; readonly y: number }) => boolean,
) {
  const touch = useRef<{ x: number; y: number; at: number } | null>(null)
  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!running || onControl(event.target) || hasSelectionIn(body.current)) return
    field.current?.focus({ preventScroll: true })
  }
  const onTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    const one = event.touches[0]
    touch.current =
      event.touches.length === 1 && one
        ? { x: one.clientX, y: one.clientY, at: event.timeStamp }
        : null
  }
  const onTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const began = touch.current
    const one = event.changedTouches[0]
    touch.current = null
    if (began === null || one === undefined || onControl(event.target)) return
    const still = Math.hypot(one.clientX - began.x, one.clientY - began.y) < TAP.px
    if (!still || event.timeStamp - began.at > TAP.ms) return
    if (hasSelectionIn(body.current)) return
    // Open tapped URLs/file paths before focusing the keyboard (preventDefault would drop click).
    if (onTapAt({ x: one.clientX, y: one.clientY })) {
      event.preventDefault()
      return
    }
    if (!running) return
    const input = field.current
    if (input === null) return
    event.preventDefault()
    if (document.activeElement === input) input.blur()
    input.focus({ preventScroll: true })
  }
  return { onClick, onTouchStart, onTouchEnd }
}

/** What a paste that got no text says. */
const pasteRefusal = (why: unknown): string =>
  why instanceof ClipboardRefused ? `Nothing pasted: ${why.message}` : 'Nothing pasted.'

/** The system clipboard's text typed as one paste. A refused read is said, never taken for an
 *  empty clipboard (TERM-152). */
export function pasteFromClipboard(type: (keys: readonly TerminalKey[]) => void): void {
  readClipboard()
    .then((text) => (text === '' ? undefined : type([{ type: 'paste', text }])))
    .catch((why: unknown) => showToast(pasteRefusal(why), 'error'))
}

/** Clipboard helpers for copying selected terminal text and pasting from system clipboard. */
export function useTerminalClipboard(
  shown: ShownTerminal,
  body: RefObject<HTMLDivElement | null>,
  running: boolean,
  type: (keys: readonly TerminalKey[]) => void,
) {
  const copy = useCallback(
    () =>
      copyTerminalSelection(shown.screen, body.current?.querySelector('.lx-signin-screen') ?? null),
    [shown.screen, body],
  )
  const paste = useCallback(() => {
    if (running) pasteFromClipboard(type)
  }, [running, type])
  return { copy, paste }
}

/** Builds the clickable link config for a live terminal pane from its cwd and host `post`. */
export function useTerminalLinks(
  entry: TerminalEntry | null,
  mouse: boolean,
  post: (intent: Intent) => void,
): TerminalLinksConfig {
  const sessionCwd = useMaybeSessionScope()?.cwd ?? null
  const open = useCallback(
    (target: TerminalLinkTarget, box: LinkBox | null, side: boolean) => {
      if ('url' in target) askAboutLink(target.url, box)
      else post({ type: 'file.open', path: target.path, lines: target.lines, side })
    },
    [post],
  )
  return { cwd: entry?.folder ?? entry?.cwd ?? sessionCwd, mouse, open }
}

/** Configuration for clickable links and file paths inside a terminal screen. */
export interface TerminalLinksConfig {
  readonly cwd: string | null
  readonly mouse: boolean
  readonly open: (target: TerminalLinkTarget, box: LinkBox | null, side: boolean) => void
}

const sameLink = (a: TerminalLink | null, b: TerminalLink | null): boolean => {
  if (a === b) return true
  if (a === null || b === null || a.marks.length !== b.marks.length) return false
  return a.marks.every((m, i) => {
    const o = b.marks[i]
    return o !== undefined && m.y === o.y && m.from === o.from && m.to === o.to
  })
}

/** Tracks hovered terminal links and opens them on click (without disrupting text selection). */
export function useScreenLinks(
  pre: RefObject<HTMLPreElement | null>,
  measure: RefObject<HTMLSpanElement | null>,
  screen: TerminalScreen,
  links: TerminalLinksConfig | undefined,
) {
  const [hovered, setHovered] = useState<TerminalLink | null>(null)
  useEffect(() => setHovered(null), [screen.lines])
  const hitAt = (event: MouseEvent): TerminalLink | null => {
    if (links === undefined) return null
    const cell = cellAtPointer(pre.current, measure.current, screen, {
      x: event.clientX,
      y: event.clientY,
    })
    return cell === null ? null : findTerminalLink(screen, cell, links.cwd)
  }
  const onMouseMove = (event: MouseEvent) => {
    const next = hitAt(event)
    setHovered((prev) => (sameLink(prev, next) ? prev : next))
  }
  const onMouseLeave = () => setHovered((prev) => (prev === null ? prev : null))
  const onClick = (event: MouseEvent) => {
    if (links === undefined || event.button !== 0 || hasSelectionIn(pre.current)) return
    const hit = hitAt(event)
    if (hit === null) return
    event.preventDefault()
    event.stopPropagation()
    const first = hit.marks[0]
    const box = first ? markBox(pre.current, measure.current, first) : null
    links.open(hit.target, box, event.metaKey || event.ctrlKey)
  }
  return { hovered, onMouseMove, onMouseLeave, onClick }
}
