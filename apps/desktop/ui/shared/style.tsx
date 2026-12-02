//! A WebView installs its own style modules without changing the native frame's tokens.
import React, { type CSSProperties } from 'react'
import { createPortal } from 'react-dom'

/** An element's style with custom properties (`--name`), which a sheet reads with `var()`. */
export type CustomStyle = CSSProperties & Record<`--${string}`, string>

export function Style({ children }: { children: string }) {
  return createPortal(<style>{children}</style>, document.head)
}
