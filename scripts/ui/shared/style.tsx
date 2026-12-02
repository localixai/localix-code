//! A WebView installs its own style modules without changing the native frame's tokens.
import React from 'react'
import { createPortal } from 'react-dom'

export function Style({ children }: { children: string }) {
  return createPortal(<style>{children}</style>, document.head)
}
