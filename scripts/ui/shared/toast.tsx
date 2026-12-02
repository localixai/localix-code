//! A compact, non-modal notice that never steals focus from the active field.
import React, { type ReactNode } from 'react'

export function Toast({ title, detail, glyph, dismiss }: {
  title: ReactNode; detail?: ReactNode; glyph?: ReactNode; dismiss: () => void
}) {
  return <aside className="lx-toast" role="alert" aria-atomic="true">
    <span className="lx-toast-icon">{glyph}</span>
    <div className="lx-toast-words"><strong>{title}</strong><span>{detail}</span></div>
    <button className="btn plain lx-toast-close" type="button" aria-label="Dismiss notification"
      onClick={dismiss}>×</button>
  </aside>
}

export const toastStyle = `
.lx-toast{position:absolute;z-index:20;bottom:calc(100% + 8px);inset-inline:var(--chat-inset,12px);margin-inline:auto;display:grid;
  grid-template-columns:auto minmax(0,1fr) auto;align-items:start;gap:8px;width:max-content;
  max-width:min(430px,calc(100% - 2 * var(--chat-inset,12px)));
  padding:8px 10px;color:var(--fg);
  animation:lx-toast-in 180ms var(--soft,var(--ease)) both;font-size:13px;line-height:16px}
.lx-toast-icon{color:var(--red);display:flex;padding-top:2px}
.lx-toast-icon svg{width:16px;height:16px}
.lx-toast-words{display:grid;gap:3px;min-width:0;overflow-wrap:anywhere}
.lx-toast-words>span{color:var(--ink-2)}
.lx-toast-close{width:24px;height:24px;padding:0;justify-content:center}
@keyframes lx-toast-in{from{opacity:0;transform:translateY(-5px)}}
@media (prefers-reduced-motion:reduce){.lx-toast{animation:none}}
`
