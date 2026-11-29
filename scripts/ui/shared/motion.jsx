//! Short text motion and disclosure used by the WebView surfaces.
import React, { Fragment, useEffect, useId, useRef, useState } from 'react'

export function BlurWords({ text, animate = true }) {
  if (!animate) return text
  return <span aria-label={text}>{text.split(' ').map((word, index) =>
    <Fragment key={index}>{index > 0 && ' '}<span className="lx-blur-word" aria-hidden="true"
      style={{ '--word-delay': `${Math.min(index, 8) * 65}ms` }}>{word}</span></Fragment>)}</span>
}

export function Shimmer({ children, className = '' }) {
  return <span className={`lx-shimmer ${className}`}>{children}</span>
}

export function Disclosure({ className, summary, children, attention = false, onToggle, defer = false }) {
  const [open, setOpen] = useState(attention)
  const toggled = useRef(false)
  const id = useId()
  useEffect(() => { if (attention && !toggled.current) setOpen(true) }, [attention])
  return <div className={`lx-disclosure ${className || ''}`} data-open={open ? '' : undefined}
    data-failed={attention ? '' : undefined}>
    <button type="button" aria-expanded={open} aria-controls={id} onClick={() => {
      toggled.current = true
      onToggle?.()
      setOpen(!open)
    }}>{summary}</button>
    <div id={id} className="lx-disclosure-body" aria-hidden={!open} inert={!open}>
      <div className="lx-disclosure-inner">{(!defer || open) && children}</div>
    </div>
  </div>
}

export const motionStyles = `
@keyframes lx-blur-in{from{opacity:0;transform:translateY(.35em);filter:blur(3px)}to{opacity:1;transform:none;filter:none}}
.lx-blur-word{display:inline-block;animation:lx-blur-in 450ms var(--soft,var(--ease)) var(--word-delay) both}
.lx-shimmer{background:linear-gradient(90deg,var(--ink-3),var(--fg),var(--ink-3));background-size:200% 100%;
  background-clip:text;-webkit-background-clip:text;color:transparent;animation:lx-shine 1.8s linear infinite}
@keyframes lx-shine{from{background-position:100% 0}to{background-position:-100% 0}}
.lx-disclosure-body{display:grid;grid-template-rows:0fr;opacity:0;visibility:hidden;
  transition:grid-template-rows 180ms var(--soft,var(--ease)),opacity 140ms var(--ease),visibility 0s 180ms}
.lx-disclosure[data-open]>.lx-disclosure-body{grid-template-rows:1fr;opacity:1;visibility:visible;transition-delay:0s}
.lx-disclosure-inner{min-height:0;overflow:hidden}
@media (prefers-reduced-motion:reduce){
  .lx-shimmer{animation:none;color:var(--ink-3)}
  .lx-blur-word{animation:none}
  .lx-disclosure-body{transition:none}
}
`
