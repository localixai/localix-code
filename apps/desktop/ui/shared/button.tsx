//! Buttons and glyphs reuse the native frame's classes and accessible names.
import React, { type ButtonHTMLAttributes, type ReactNode } from 'react'

export function Glyph({ path, grid = 12, size = grid, className }: {
  path: string | undefined; grid?: number; size?: number; className?: string | undefined
}) {
  return <svg width={size} height={size} viewBox={`0 0 ${grid} ${grid}`} className={className} aria-hidden="true">
    <path d={path} />
  </svg>
}

export function IconButton({ label, title = label, className = 'btn plain ico', children, ...props }:
  { label: string; children?: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={className} aria-label={label} title={title} {...props}>{children}</button>
}
