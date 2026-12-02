//! Motion shared by the WebView surfaces: the disclosure row that opens what it holds; words at
//! work with a band of light sweeping across them (Shimmer); words that rise out of a blur one
//! after another as they take another's place (BlurWords). All of it CSS, so a long transcript
//! runs no script per row; Reduce Motion draws each still.
import React, { Fragment, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'

/** A row that opens what it holds. With `defer`, what it holds is made on the first opening and
 *  kept until the row has finished closing, so it never empties before it folds away. It starts
 *  open with `initial`, and opens of itself when it comes to need `attention` (a failure). */
export function Disclosure({ className, summary, children, attention = false, initial = false, onToggle, defer = false }: {
  className?: string | undefined; summary: ReactNode; children?: ReactNode; attention?: boolean; initial?: boolean
  onToggle?: (() => void) | undefined; defer?: boolean
}) {
  const [open, setOpen] = useState(attention || initial)
  const [held, setHeld] = useState(attention || initial)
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

/** Text with a bright band sweeping across it on a loop, the sheen of work at work. It stays real
 *  text; Reduce Motion draws it plain in the quiet ink. `duration` is seconds per sweep, `spread`
 *  the band's width as a percent of the text. */
export function Shimmer({ children, duration = 1.8, spread = 18, className }: {
  children?: ReactNode; duration?: number; spread?: number; className?: string | undefined
}) {
  const style: CSSProperties & Record<`--${string}`, string> = {
    '--lx-shimmer-duration': `${duration}s`,
    '--lx-shimmer-from': `${50 - spread / 2}%`,
    '--lx-shimmer-to': `${50 + spread / 2}%`,
  }
  return <span className={className ? `lx-shimmer ${className}` : 'lx-shimmer'} style={style}>{children}</span>
}

/** Words rising out of a blur one after another and settling sharp: a chain's summary taking the
 *  place of the call that was at work. A screen reader hears the sentence once; `play` false (a
 *  row that mounted already settled) draws plain text. */
export function BlurWords({ text, play = true, stagger = 0.05, className }: {
  text: string; play?: boolean; stagger?: number; className?: string | undefined
}) {
  if (!play) return <span className={className}>{text}</span>
  const words = text.split(' ')
  return <span className={className} aria-label={text}>
    {words.map((word, index) => <Fragment key={index}>
      <span aria-hidden="true" className="lx-blur-word"
        style={{ animationDelay: `${Math.min(index, 8) * stagger}s` }}>{word}</span>
      {index < words.length - 1 ? ' ' : null}
    </Fragment>)}
  </span>
}

export const motionStyles = `
.lx-disclosure-body{display:grid;grid-template-rows:0fr;opacity:0;visibility:hidden;
  transition:grid-template-rows 180ms var(--soft,var(--ease)),opacity 140ms var(--ease),visibility 0s 180ms}
.lx-disclosure[data-open]>.lx-disclosure-body{grid-template-rows:1fr;opacity:1;visibility:visible;transition-delay:0s}
.lx-disclosure-inner{min-height:0;overflow:hidden}
.lx-shimmer{--lx-shimmer-base:var(--ink-2);--lx-shimmer-shine:var(--fg);display:inline-block;
  background-image:linear-gradient(90deg,var(--lx-shimmer-base) 0%,var(--lx-shimmer-base) var(--lx-shimmer-from,41%),
    var(--lx-shimmer-shine) 50%,var(--lx-shimmer-base) var(--lx-shimmer-to,59%),var(--lx-shimmer-base) 100%);
  background-size:250% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;
  animation:lx-shine var(--lx-shimmer-duration,1.8s) linear infinite}
@keyframes lx-shine{from{background-position:100% 0}to{background-position:-50% 0}}
.lx-blur-word{display:inline-block;will-change:transform,filter;animation:lx-blur-in .45s cubic-bezier(.22,1,.36,1) both}
@keyframes lx-blur-in{from{opacity:0;transform:translateY(.3em);filter:blur(4px)}}
@media (prefers-reduced-motion:reduce){
  .lx-disclosure-body{transition:none}
  .lx-shimmer{animation:none;background:none;color:var(--ink-2)}
  .lx-blur-word{animation:none}
}
`
