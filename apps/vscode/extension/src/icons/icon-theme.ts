/**
 * A file icon theme's JSON turned into the page's `FileIconTheme`, pure and tolerant (S18): the
 * theme file is another extension's, so every field is checked and a wrong one left out. The
 * `light` or `highContrast` section overrides the base maps for those colour theme kinds; font
 * and image paths are resolved against the theme file and turned into URIs a page may load.
 */
import { dirname, resolve } from 'node:path'

import type { FileIconDef, FileIconTheme } from '@localix-code/contracts'

const COLOR_KINDS = ['dark', 'light', 'highContrast', 'highContrastLight'] as const
export type ColorKind = (typeof COLOR_KINDS)[number]

type Json = Readonly<Record<string, unknown>>

function object(value: unknown): Json | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Json)
    : null
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function strings(value: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, entry] of Object.entries(object(value) ?? {})) {
    if (typeof entry === 'string') out[key] = entry
  }
  return out
}

/** `\E001` (as the JSON gives it) → the character U+E001; any other text as it is. */
export function decodeGlyph(raw: string): string {
  const escaped = /^\\([0-9a-fA-F]{1,6})$/.exec(raw)
  if (escaped === null) return raw
  const code = Number.parseInt(escaped[1] ?? '', 16)
  return code <= 0x10ffff ? String.fromCodePoint(code) : raw
}

/** The sections that override the base for this colour theme kind, in order. */
const OVERRIDES: Readonly<Record<ColorKind, readonly string[]>> = {
  dark: [],
  light: ['light'],
  highContrast: ['highContrast'],
  highContrastLight: ['light', 'highContrast'],
}

const MAPS = ['fileNames', 'fileExtensions', 'languageIds', 'folderNames'] as const
const SINGLES = ['file', 'folder', 'folderExpanded'] as const

interface Associations {
  readonly maps: Readonly<Record<(typeof MAPS)[number], Readonly<Record<string, string>>>>
  readonly singles: Readonly<Record<(typeof SINGLES)[number], string | null>>
}

/** The base associations with the kind's sections laid over them, key by key. */
export function mergeVariant(theme: Json, kind: ColorKind): Associations {
  const layers = [theme, ...OVERRIDES[kind].map((name) => object(theme[name]) ?? {})]
  const map = (name: (typeof MAPS)[number]) =>
    Object.assign({}, ...layers.map((layer) => strings(layer[name]))) as Record<string, string>
  const single = (name: (typeof SINGLES)[number]): string | null =>
    layers.reduce<string | null>((found, layer) => text(layer[name]) ?? found, null)
  return {
    maps: {
      fileNames: map('fileNames'),
      fileExtensions: map('fileExtensions'),
      languageIds: map('languageIds'),
      folderNames: map('folderNames'),
    },
    singles: {
      file: single('file'),
      folder: single('folder'),
      folderExpanded: single('folderExpanded'),
    },
  }
}

/** A path written in the theme file, as an absolute path beside it. */
export function themePath(themeFile: string, relative: string): string {
  return resolve(dirname(themeFile), relative)
}

export interface ThemeSource {
  /** The theme file's absolute path, which its relative paths are read against. */
  readonly file: string
  readonly json: unknown
  readonly kind: ColorKind
  /** An absolute path as a URI the page may load. */
  readonly toUri: (path: string) => string
}

function fontsOf(theme: Json, source: ThemeSource): FileIconTheme['fonts'] {
  const list = Array.isArray(theme['fonts']) ? theme['fonts'] : []
  return list.flatMap((raw) => {
    const font = object(raw)
    const first = object(Array.isArray(font?.['src']) ? font['src'][0] : null)
    const id = text(font?.['id'])
    const path = text(first?.['path'])
    if (font === null || id === null || path === null) return []
    return [
      {
        id,
        src: source.toUri(themePath(source.file, path)),
        format: text(first?.['format']) ?? 'woff',
        weight: text(font['weight']) ?? 'normal',
        style: text(font['style']) ?? 'normal',
      },
    ]
  })
}

function iconOf(raw: unknown, defaultFont: string | null, source: ThemeSource): FileIconDef | null {
  const def = object(raw)
  if (def === null) return null
  const image = text(def['iconPath'])
  if (image !== null) return { kind: 'image', src: source.toUri(themePath(source.file, image)) }
  const glyph = text(def['fontCharacter'])
  const font = text(def['fontId']) ?? defaultFont
  if (glyph === null || font === null) return null
  return {
    kind: 'glyph',
    font,
    char: decodeGlyph(glyph),
    color: text(def['fontColor']),
    size: text(def['fontSize']),
  }
}

/** The page's theme; null when the JSON is no icon theme. */
export function iconTheme(source: ThemeSource): FileIconTheme | null {
  const theme = object(source.json)
  if (theme === null) return null
  const fonts = fontsOf(theme, source)
  const icons: Record<string, FileIconDef> = {}
  for (const [id, raw] of Object.entries(object(theme['iconDefinitions']) ?? {})) {
    const icon = iconOf(raw, fonts[0]?.id ?? null, source)
    if (icon !== null) icons[id] = icon
  }
  const { maps, singles } = mergeVariant(theme, source.kind)
  return {
    fonts,
    icons,
    file: singles.file,
    folder: singles.folder,
    folderOpen: singles.folderExpanded,
    names: maps.fileNames,
    extensions: maps.fileExtensions,
    languages: maps.languageIds,
    folderNames: maps.folderNames,
  }
}
