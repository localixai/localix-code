//! Buttons and glyphs reuse the native frame's classes and accessible names.
import React from 'react'

export function Glyph({ path, grid = 12, size = grid, className }) {
  return <svg width={size} height={size} viewBox={`0 0 ${grid} ${grid}`} className={className} aria-hidden="true">
    <path d={path} />
  </svg>
}

export function IconButton({ label, title = label, className = 'btn plain ico', children, ...props }) {
  return <button type="button" className={className} aria-label={label} title={title} {...props}>{children}</button>
}
