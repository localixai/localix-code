//! One anchored panel at a time, with the page's keyboard and focus behavior in one place.
import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

const Panels = createContext(null)
export const usePanel = () => useContext(Panels)

export function PanelHost({ children, content, thread }) {
  const [open, setOpen] = useState(null)
  const panel = useRef(null)
  const [style, setStyle] = useState()
  const active = open?.thread === thread ? open : null
  const close = (focus) => {
    if (focus) active?.anchor.focus()
    setOpen(null)
  }
  const show = (kind, anchor) => setOpen({ kind, anchor, thread })
  const toggle = (kind, anchor) => active?.kind === kind ? close(false) : show(kind, anchor)
  useLayoutEffect(() => {
    if (!active) return
    const { kind, anchor } = active
    const node = panel.current
    const place = () => {
      const at = anchor.getBoundingClientRect()
      if (kind === 'history') setStyle({ top: at.bottom + 6, right: Math.max(8, innerWidth - at.right),
        maxHeight: Math.max(0, Math.min(480, innerHeight - at.bottom - 24)), transformOrigin: 'top right' })
      else setStyle({ left: Math.max(8, Math.min(at.left, innerWidth - node.offsetWidth - 8)),
        bottom: innerHeight - at.top + 6, maxHeight: Math.max(0, Math.min(480, at.top - 24)),
        transformOrigin: 'bottom left' })
    }
    place()
    const first = node.querySelector('input') ?? node.querySelector('[role=tab][aria-selected=true], .row[aria-checked=true], .row')
    first?.focus()
    node.querySelector('.row[aria-checked=true], .row[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' })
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
        anchor.focus()
        setOpen(null)
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const rows = [...node.querySelectorAll('.row:not([hidden],:disabled)')]
        if (!rows.length) return
        e.preventDefault()
        const index = rows.indexOf(document.activeElement)
        const row = index < 0 && e.key === 'ArrowUp' ? rows.at(-1) :
          rows[Math.max(0, Math.min(rows.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1)))]
        row.focus()
        row.scrollIntoView({ block: 'nearest' })
      }
    }
    document.addEventListener('mousedown', outside)
    document.addEventListener('keydown', keyboard, true)
    return () => {
      window.removeEventListener('resize', place)
      document.removeEventListener('mousedown', outside)
      document.removeEventListener('keydown', keyboard, true)
    }
  }, [active])
  const classes = { history: 'chats', model: 'model-picker', usage: 'card' }
  const labels = { history: 'Chats', model: 'Choose a Model', usage: 'Usage' }
  return <Panels.Provider value={{ kind: active?.kind, show, toggle, close }}>
    {children}
    {active && createPortal(<div key={active.kind} ref={panel} className={`panel ${classes[active.kind]}`}
      role="dialog" aria-label={labels[active.kind]} style={style}>{content(active.kind, close)}</div>, document.body)}
  </Panels.Provider>
}
