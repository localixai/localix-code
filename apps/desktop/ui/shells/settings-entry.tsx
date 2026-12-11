//! The React settings form consumes the same native frames as the shortcut editor.
import React from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { Preferences } from './preferences'
import type { Daemon, Post, SettingsFrame, UpdateRow } from './settings-types'

/** What the page's script tells the form: each as the window says it. */
export interface PreferencesMount {
  settings(next: SettingsFrame): void
  update(next: UpdateRow): void
  daemon(next: Daemon): void
  paint(): void
}

declare global {
  interface Window {
    mountPreferences: typeof mountPreferences
  }
}

export function mountPreferences(node: Element, post: Post): PreferencesMount {
  const root = createRoot(node)
  let frame: SettingsFrame | undefined
  let update: UpdateRow | undefined
  let daemon: Daemon | undefined
  const paint = () =>
    flushSync(() =>
      root.render(
        <Preferences
          frame={frame}
          update={update}
          daemon={daemon}
          reduced={document.documentElement.hasAttribute('data-reduced')}
          post={post}
          change={(key, value) => {
            if (!frame || frame.settings[key] === value) return
            frame = { ...frame, settings: { ...frame.settings, [key]: value } }
            paint()
            post({ [key]: value })
          }}
        />,
      ),
    )
  paint()
  return {
    settings(next) {
      frame = next
      paint()
    },
    update(next) {
      update = next
      paint()
    },
    daemon(next) {
      daemon = next
      paint()
    },
    paint,
  }
}

window.mountPreferences = mountPreferences
