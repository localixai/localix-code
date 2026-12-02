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
