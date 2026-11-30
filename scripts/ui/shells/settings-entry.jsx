//! The React settings form consumes the same native frames as the shortcut editor.
import React from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { Preferences } from './preferences'

export function mountPreferences(node, post) {
  const root = createRoot(node)
  let frame, update, daemon
  const paint = () => flushSync(() => root.render(<Preferences frame={frame} update={update} daemon={daemon}
    reduced={document.documentElement.hasAttribute('data-reduced')} post={post} change={(key, value) => {
      if (!frame || frame.settings[key] === value) return
      frame = { ...frame, settings: { ...frame.settings, [key]: value } }
      paint()
      post({ [key]: value })
    }} />))
  paint()
  return {
    settings(next) { frame = next; paint() },
    update(next) { update = next; paint() },
    daemon(next) { daemon = next; paint() },
    paint,
  }
}

window.mountPreferences = mountPreferences
