/**
 * The editor's file icon theme read for lookups, and which icon a path gets: a folder by its
 * name, then the theme's folder icon; a file by its exact name, then its longest extension
 * (`a.test.ts` tries `test.ts`, then `ts`), then the language its extension usually means, then
 * the theme's file icon. Names are compared in lower case, as the editor does. Pure.
 */
import type { FileIconDef, FileIconTheme } from '@localix-code/contracts'

import { basename } from './paths.ts'

/** The language ids common extensions mean, for themes that map languages rather than extensions. */
const LANGUAGES: Readonly<Record<string, string>> = {
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'typescriptreact',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'javascriptreact',
  json: 'json',
  jsonc: 'jsonc',
  md: 'markdown',
  css: 'css',
  scss: 'scss',
  less: 'less',
  html: 'html',
  py: 'python',
  rs: 'rust',
  go: 'go',
  java: 'java',
  kt: 'kotlin',
  swift: 'swift',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cc: 'cpp',
  hpp: 'cpp',
  cs: 'csharp',
  rb: 'ruby',
  php: 'php',
  sh: 'shellscript',
  bash: 'shellscript',
  zsh: 'shellscript',
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'toml',
  xml: 'xml',
  sql: 'sql',
  lua: 'lua',
  vue: 'vue',
  svelte: 'svelte',
  dockerfile: 'dockerfile',
}

/** A theme with its lookups in lower case, made once per theme. */
export interface IconIndex {
  readonly theme: FileIconTheme
  readonly names: ReadonlyMap<string, string>
  readonly extensions: ReadonlyMap<string, string>
  readonly languages: ReadonlyMap<string, string>
  readonly folderNames: ReadonlyMap<string, string>
}

const lower = (table: Readonly<Record<string, string>>): Map<string, string> =>
  new Map(Object.entries(table).map(([key, value]) => [key.toLowerCase(), value]))

export function indexTheme(theme: FileIconTheme): IconIndex {
  return {
    theme,
    names: lower(theme.names),
    extensions: lower(theme.extensions),
    languages: lower(theme.languages),
    folderNames: lower(theme.folderNames),
  }
}

/** The extensions of a name, longest first: `a.test.ts` → `test.ts`, `ts`. */
export function extensionsOf(name: string): string[] {
  const parts = name.split('.')
  return parts.slice(1).map((_, index) => parts.slice(index + 1).join('.'))
}

function fileId(index: IconIndex, name: string): string | null {
  const exact = index.names.get(name)
  if (exact) return exact
  const extensions = extensionsOf(name)
  for (const extension of extensions) {
    const id = index.extensions.get(extension)
    if (id) return id
  }
  const language = LANGUAGES[extensions.at(-1) ?? name]
  return (language ? index.languages.get(language) : undefined) ?? index.theme.file
}

/** The icon a file or folder gets in the theme, or null when the theme has none for it. */
export function iconFor(index: IconIndex, path: string, folder: boolean): FileIconDef | null {
  const name = basename(path).toLowerCase()
  const id = folder ? (index.folderNames.get(name) ?? index.theme.folder) : fileId(index, name)
  return id === null ? null : (index.theme.icons[id] ?? null)
}
