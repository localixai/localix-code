/**
 * A file's or folder's icon from the editor's file icon theme, so the chat shows the icons the
 * explorer does. The host sends the theme (`icons`); the provider keeps it, loads its fonts through
 * the FontFace API (no style element, so the page's strict policy needs no nonce for it) and reads
 * it for lookups once. An icon is a glyph of a theme font in its colour, or an image; with no
 * theme, or no icon for the path, the caller's own glyph is drawn.
 */
import type { FileIconDef, FileIconTheme } from '@localix-code/contracts'
import type { CSSProperties, FC, ReactNode } from 'react'
import { createContext, useContext, useEffect, useMemo, useState } from 'react'

import { FileGlyph } from '../files/file-glyph.tsx'
import { useHost } from '../host.tsx'
import type { IconIndex } from '../lib/icon-theme.ts'
import { iconFor, indexTheme } from '../lib/icon-theme.ts'

const ThemeContext = createContext<IconIndex | null>(null)

/** The family a theme font is loaded under, apart from every page font. */
const family = (font: string): string => `lx-icons-${font}`

/** Loads the theme's fonts into the page; a font that fails leaves its icons to the fallback. */
function useFonts(theme: FileIconTheme | null) {
  useEffect(() => {
    if (!theme || typeof FontFace === 'undefined') return undefined
    const faces = theme.fonts.map(
      (font) =>
        new FontFace(family(font.id), `url("${font.src}") format("${font.format}")`, {
          weight: font.weight,
          style: font.style,
        }),
    )
    for (const face of faces) {
      document.fonts.add(face)
      face.load().catch(() => document.fonts.delete(face))
    }
    return () => {
      for (const face of faces) document.fonts.delete(face)
    }
  }, [theme])
}

/** Hears the host's file icon theme for everything under it. */
export function IconThemeProvider({ children }: { readonly children: ReactNode }) {
  const host = useHost()
  const [theme, setTheme] = useState<FileIconTheme | null>(null)
  useEffect(
    () =>
      host.listen((signal) => {
        if ('theme' in signal) setTheme(signal.theme)
      }),
    [host],
  )
  useFonts(theme)
  const index = useMemo(() => (theme ? indexTheme(theme) : null), [theme])
  return <ThemeContext.Provider value={index}>{children}</ThemeContext.Provider>
}

type Draws = {
  readonly [K in FileIconDef['kind']]: FC<{
    readonly icon: Extract<FileIconDef, { kind: K }>
    readonly size: number
  }>
}

const DRAWS: Draws = {
  glyph: ({ icon, size }) => {
    const style: CSSProperties = {
      fontFamily: family(icon.font),
      fontSize: icon.size ?? `${size}px`,
      width: size,
      height: size,
      ...(icon.color ? { color: icon.color } : {}),
    }
    return (
      <span className="lx-file-icon" style={style} aria-hidden="true">
        {icon.char}
      </span>
    )
  },
  image: ({ icon, size }) => (
    <img
      className="lx-file-icon"
      src={icon.src}
      width={size}
      height={size}
      alt=""
      draggable={false}
    />
  ),
}

export interface FileIconProps {
  readonly path: string
  readonly folder?: boolean
  readonly size?: number
  /** A folder shown open. */
  readonly open?: boolean
  /** Drawn when there is no theme or it has no icon for the path; vscode-icons' glyph if absent. */
  readonly fallback?: ReactNode
}

export function FileIcon(props: FileIconProps) {
  const { path, folder = false, open = false, size = 14, fallback } = props
  const index = useContext(ThemeContext)
  const icon = useMemo(() => (index ? iconFor(index, path, folder) : null), [index, path, folder])
  if (!icon) {
    if (fallback !== undefined) return fallback
    const name = path.split('/').at(-1) ?? path
    return <FileGlyph name={name} folder={folder} open={open} size={size} />
  }
  const Draw = DRAWS[icon.kind] as FC<{ readonly icon: FileIconDef; readonly size: number }>
  return <Draw icon={icon} size={size} />
}
