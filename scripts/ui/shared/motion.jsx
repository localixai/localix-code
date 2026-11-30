//! Short text motion and disclosure used by the WebView surfaces.
import React, { useEffect, useId, useRef, useState } from 'react'

export function Shimmer({ children, className = '' }) {
  return <span className={`lx-shimmer ${className}`}>{children}</span>
}

/** A row that opens what it holds. With `defer`, what it holds is made on the first opening and
 *  kept until the row has finished closing, so it never empties before it folds away. */
export function Disclosure({ className, summary, children, attention = false, onToggle, defer = false }) {
  const [open, setOpen] = useState(attention)
  const [held, setHeld] = useState(attention)
  const toggled = useRef(false)
  const id = useId()
  useEffect(() => {
    if (attention && !toggled.current) { setOpen(true); setHeld(true) }
  }, [attention])
  return <div className={`lx-disclosure ${className || ''}`} data-open={open ? '' : undefined}
    data-failed={attention ? '' : undefined}>
    <button type="button" aria-expanded={open} aria-controls={id} onClick={() => {
      toggled.current = true
      onToggle?.()
      setHeld(true)
      setOpen((was) => !was)
    }}>{summary}</button>
    <div id={id} className="lx-disclosure-body" aria-hidden={!open} inert={!open}
      onTransitionEnd={(event) => {
        // `visibility` turns last, once the fold has finished closing.
        if (event.target === event.currentTarget && event.propertyName === 'visibility' && !open) setHeld(false)
      }}>
      <div className="lx-disclosure-inner">{(!defer || open || held) && children}</div>
    </div>
  </div>
}

export const motionStyles = `
.lx-shimmer{background:linear-gradient(90deg,var(--ink-2),var(--fg),var(--ink-2));background-size:200% 100%;
  background-clip:text;-webkit-background-clip:text;color:transparent;animation:lx-shine 1.8s linear infinite}
@keyframes lx-shine{from{background-position:100% 0}to{background-position:-100% 0}}
.lx-disclosure-body{display:grid;grid-template-rows:0fr;opacity:0;visibility:hidden;
  transition:grid-template-rows 180ms var(--soft,var(--ease)),opacity 140ms var(--ease),visibility 0s 180ms}
.lx-disclosure[data-open]>.lx-disclosure-body{grid-template-rows:1fr;opacity:1;visibility:visible;transition-delay:0s}
.lx-disclosure-inner{min-height:0;overflow:hidden}
@media (prefers-reduced-motion:reduce){
  .lx-shimmer{animation:none;color:var(--ink-2)}
  .lx-disclosure-body{transition:none}
}
`
