//! The usage card: one panel anchored over the ring, with its keyboard and focus behaviour in one
//! place. Every choice the chat offers is the window's own menu instead (`model-menu.ts`,
//! `history.tsx`); this card holds figures, which a menu does not.
import React, { createContext, useContext, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { nth } from '../shared/nth'

/** The panels the chat opens: the usage card alone. */
export type PanelKind = 'usage'

/** What the panel's host gives what is in it: the kind open, and how to open, toggle and close one. */
export interface Panel {
  readonly kind: PanelKind | undefined
  readonly show: (kind: PanelKind, anchor: HTMLElement, back?: HTMLElement) => void
  readonly toggle: (kind: PanelKind, anchor: HTMLElement) => void
  /** Closes the panel, its focus back on what opened it when `focus`. */
  readonly close: (focus: boolean) => void
}

/** A panel open: its kind, the element it is placed by, what takes the focus as it closes, and
 *  the chat it was opened in. */
interface Open {
  readonly kind: PanelKind
  readonly anchor: HTMLElement
  readonly back: HTMLElement
  readonly thread: number
}

const Panels = createContext<Panel | null>(null)
const moves = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End'])
/** The rows a person can reach: none that is off, or inside a part that is put away. */
export const shown = (node: ParentNode): HTMLElement[] => [...node.querySelectorAll<HTMLElement>('.row:not(:disabled)')]
  .filter((row) => !row.closest('[hidden]'))
function step(rows: readonly HTMLElement[], index: number, key: string): HTMLElement {
  if (key === 'Home') return nth(rows, 0)
  if (key === 'End' || (index < 0 && key === 'ArrowUp')) return nth(rows, rows.length - 1)
  return nth(rows, Math.max(0, Math.min(rows.length - 1, index + (key === 'ArrowDown' ? 1 : -1))))
}
/** The panel's host; a part drawn outside one is the page's mistake. */
export function usePanel(): Panel {
  const panel = useContext(Panels)
  if (!panel) throw new Error('a panel is used outside its host')
  return panel
}
/** A field a person types into, which Escape may clear first. */
const isField = (node: Element): node is HTMLInputElement | HTMLTextAreaElement =>
  node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement
/** Whether an event's target is inside one of `nodes`. */
const within = (target: EventTarget | null, ...nodes: readonly Node[]) =>
  target instanceof Node && nodes.some((node) => node.contains(target))

interface HostProps {
  readonly children: ReactNode
  /** What the panel of `kind` holds, given how to close it. */
  readonly content: (kind: PanelKind, close: (focus: boolean) => void) => ReactNode
  /** The chat shown: a panel opened in another one is not shown. */
  readonly thread: number
}

export function PanelHost({ children, content, thread }: HostProps) {
  const [open, setOpen] = useState<Open | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [style, setStyle] = useState<CSSProperties>()
  const active = open?.thread === thread ? open : null
  const close = (focus: boolean) => {
    if (focus) (active?.back.isConnected ? active.back : active?.anchor)?.focus()
    setOpen(null)
  }
  // `back` takes the focus when the panel closes: what opened it.
  const show = (kind: PanelKind, anchor: HTMLElement, back = anchor) => setOpen({ kind, anchor, back, thread })
  const toggle = (kind: PanelKind, anchor: HTMLElement) => active?.kind === kind ? close(false) : show(kind, anchor)
  useLayoutEffect(() => {
    if (!active) return
    const { anchor } = active
    const node = panel.current
    if (!node) return
    const place = () => {
      const at = anchor.getBoundingClientRect()
      setStyle({ left: Math.max(8, Math.min(at.left, innerWidth - node.offsetWidth - 8)),
        bottom: innerHeight - at.top + 6, maxHeight: Math.max(0, Math.min(480, at.top - 24)),
        transformOrigin: 'bottom left' })
    }
    place()
    window.addEventListener('resize', place)
    const outside = (e: MouseEvent) => {
      if (!within(e.target, node, anchor)) setOpen(null)
    }
    const keyboard = (e: KeyboardEvent) => {
      if (e.isComposing) return
      const target = e.target instanceof Element ? e.target : null
      if (e.key === 'Escape') {
        if (target?.matches('[data-clear-on-escape]') && isField(target) && target.value) return
        e.preventDefault()
        e.stopPropagation()
        active.back.focus()
        setOpen(null)
      } else if (moves.has(e.key) && !target?.closest('[role=tablist]')) {
        // Home and End belong to a field's caret; from a row they go to the first and last row.
        if ((e.key === 'Home' || e.key === 'End') && !document.activeElement?.matches?.('.row')) return
        const rows = shown(node)
        if (!rows.length) return
        e.preventDefault()
        const now = document.activeElement
        const row = step(rows, now instanceof HTMLElement ? rows.indexOf(now) : -1, e.key)
        row.focus()
        row.scrollIntoView({ block: 'nearest' })
      }
    }
    // A panel is a place of its own: when the keyboard's focus goes elsewhere, it closes.
    const leave = (e: FocusEvent) => {
      if (!within(e.target, node, anchor)) setOpen(null)
    }
    document.addEventListener('mousedown', outside)
    document.addEventListener('keydown', keyboard, true)
    document.addEventListener('focusin', leave)
    return () => {
      window.removeEventListener('resize', place)
      document.removeEventListener('mousedown', outside)
      document.removeEventListener('keydown', keyboard, true)
      document.removeEventListener('focusin', leave)
    }
  }, [active])
  const classes: Readonly<Record<PanelKind, string>> = { usage: 'card' }
  const labels: Readonly<Record<PanelKind, string>> = { usage: 'Usage' }
  return <Panels.Provider value={{ kind: active?.kind, show, toggle, close }}>
    {children}
    {active && createPortal(<div key={active.kind} ref={panel} className={`panel ${classes[active.kind]}`}
      role="dialog" aria-label={labels[active.kind]} style={style}>{content(active.kind, close)}</div>, document.body)}
  </Panels.Provider>
}
