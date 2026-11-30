//! The usage card: one panel anchored over the ring, with its keyboard and focus behaviour in one
//! place. Every choice the chat offers is the window's own menu instead (`model-menu.js`,
//! `history.jsx`); this card holds figures, which a menu does not.
import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

const Panels = createContext(null)
const moves = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End'])
/** The rows a person can reach: none that is off, or inside a part that is put away. */
export const shown = (node) => [...node.querySelectorAll('.row:not(:disabled)')]
  .filter((row) => !row.closest('[hidden]'))
function step(rows, index, key) {
  if (key === 'Home') return rows[0]
  if (key === 'End' || (index < 0 && key === 'ArrowUp')) return rows.at(-1)
  return rows[Math.max(0, Math.min(rows.length - 1, index + (key === 'ArrowDown' ? 1 : -1)))]
}
export const usePanel = () => useContext(Panels)

export function PanelHost({ children, content, thread }) {
  const [open, setOpen] = useState(null)
  const panel = useRef(null)
  const [style, setStyle] = useState()
  const active = open?.thread === thread ? open : null
  const close = (focus) => {
    if (focus) (active?.back.isConnected ? active.back : active?.anchor)?.focus()
    setOpen(null)
  }
  // `back` takes the focus when the panel closes: what opened it.
  const show = (kind, anchor, back = anchor) => setOpen({ kind, anchor, back, thread })
  const toggle = (kind, anchor) => active?.kind === kind ? close(false) : show(kind, anchor)
  useLayoutEffect(() => {
    if (!active) return
    const { anchor } = active
    const node = panel.current
    const place = () => {
      const at = anchor.getBoundingClientRect()
      setStyle({ left: Math.max(8, Math.min(at.left, innerWidth - node.offsetWidth - 8)),
        bottom: innerHeight - at.top + 6, maxHeight: Math.max(0, Math.min(480, at.top - 24)),
        transformOrigin: 'bottom left' })
    }
    place()
    window.addEventListener('resize', place)
    const outside = (e) => {
      if (!node.contains(e.target) && !anchor.contains(e.target)) setOpen(null)
    }
    const keyboard = (e) => {
      if (e.isComposing) return
      if (e.key === 'Escape') {
        if (e.target.matches?.('[data-clear-on-escape]') && e.target.value) return
        e.preventDefault()
        e.stopPropagation()
        active.back.focus()
        setOpen(null)
      } else if (moves.has(e.key) && !e.target.closest?.('[role=tablist]')) {
        // Home and End belong to a field's caret; from a row they go to the first and last row.
        if ((e.key === 'Home' || e.key === 'End') && !document.activeElement?.matches?.('.row')) return
        const rows = shown(node)
        if (!rows.length) return
        e.preventDefault()
        const row = step(rows, rows.indexOf(document.activeElement), e.key)
        row.focus()
        row.scrollIntoView({ block: 'nearest' })
      }
    }
    // A panel is a place of its own: when the keyboard's focus goes elsewhere, it closes.
    const leave = (e) => {
      if (!node.contains(e.target) && !anchor.contains(e.target)) setOpen(null)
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
  const classes = { usage: 'card' }
  const labels = { usage: 'Usage' }
  return <Panels.Provider value={{ kind: active?.kind, show, toggle, close }}>
    {children}
    {active && createPortal(<div key={active.kind} ref={panel} className={`panel ${classes[active.kind]}`}
      role="dialog" aria-label={labels[active.kind]} style={style}>{content(active.kind, close, style)}</div>, document.body)}
  </Panels.Provider>
}
