/**
 * A tool's text read as code: a body that is one fenced block, or what a read tool returned, with
 * its language (the fence's, else the file's extension), the line numbers tools print in front
 * (`   12→text`, `12\ttext`, `  12  text`, `L12: text`) taken off into a gutter when most lines
 * have them and they rise, and blank lines at either end trimmed. Pure: no highlighting here.
 */

interface CodeLine {
  /** The line's number in its file, when known. */
  readonly number: number | null
  readonly text: string
}

export interface CodeText {
  readonly language: string | null
  readonly lines: readonly CodeLine[]
  /** The lines carry their numbers: the view draws a gutter. */
  readonly numbered: boolean
}

/** One whole fenced block: its fence, its info string, its text. */
const FENCE = /^(`{3,}|~{3,})([^\n]*)\n([\s\S]*?)\n?\1[ \t]*$/

/** The text of a body that is one fenced block, and the language its fence names. */
export function unfence(markdown: string): { language: string | null; text: string } | null {
  const match = FENCE.exec(markdown.trim())
  if (!match) return null
  const info = (match[2] ?? '').trim().split(/\s+/)[0] ?? ''
  return { language: info === '' ? null : info, text: match[3] ?? '' }
}

/** Extensions the highlighter knows by another name. */
const EXTENSIONS: Readonly<Record<string, string>> = {
  mjs: 'js',
  cjs: 'js',
  mts: 'ts',
  cts: 'ts',
  jsonc: 'json',
  json5: 'json',
  h: 'c',
  hpp: 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  yml: 'yaml',
  md: 'markdown',
  kts: 'kotlin',
  kt: 'kotlin',
  zsh: 'bash',
  sh: 'bash',
}

/** Files named for what they are, with no extension. */
const NAMES: Readonly<Record<string, string>> = { dockerfile: 'dockerfile', makefile: 'makefile' }

/** The language a path's name says: its extension, or a known file name; null when neither. */
export function languageOf(path: string): string | null {
  const name = (path.split(/[\\/]/).pop() ?? '').toLowerCase()
  const known = NAMES[name]
  if (known) return known
  const dot = name.lastIndexOf('.')
  if (dot <= 0 || dot === name.length - 1) return null
  const extension = name.slice(dot + 1)
  return EXTENSIONS[extension] ?? extension
}

/** The prefixes tools number lines with; each gives the number and the line's text. */
const GUTTERS: readonly RegExp[] = [
  /^\s*(\d+)→(.*)$/,
  /^\s*(\d+)\t(.*)$/,
  /^L(\d+): ?(.*)$/,
  /^\s*(\d+)(?: {2,}(.*))?$/,
]

/** A numbered empty line, which some tools print as the number alone. */
const BARE = /^\s*(\d+)\s*$/

/** "Most lines": the share of lines a prefix must cover to be read as a gutter. */
const MOST = 0.8

const isBlank = (line: string): boolean => line.trim() === ''

function trimBlank<T>(lines: readonly T[], blank: (line: T) => boolean): T[] {
  let start = 0
  let end = lines.length
  while (start < end && blank(lines[start] as T)) start++
  while (end > start && blank(lines[end - 1] as T)) end--
  return lines.slice(start, end)
}

/** The lines read through one prefix, when it numbers most of them and the numbers rise. */
function throughGutter(lines: readonly string[], gutter: RegExp): CodeLine[] | null {
  let matched = 0
  let last = 0
  const read: CodeLine[] = []
  for (const line of lines) {
    const match = gutter.exec(line) ?? BARE.exec(line)
    if (!match) {
      read.push({ number: null, text: line })
      continue
    }
    const number = Number(match[1])
    if (number <= last) return null
    last = number
    matched++
    read.push({ number, text: match[2] ?? '' })
  }
  return matched >= 2 && matched >= lines.length * MOST ? read : null
}

/** Text as code lines: numbers taken off when the text carries them, else counted from `first`. */
export function codeText(text: string, language: string | null, first: number | null): CodeText {
  const lines = trimBlank(text.replace(/\r\n?/g, '\n').split('\n'), isBlank)
  for (const gutter of GUTTERS) {
    const read = throughGutter(lines, gutter)
    if (read) {
      return { language, lines: trimBlank(read, (line) => isBlank(line.text)), numbered: true }
    }
  }
  const numbered = first !== null
  const at = first ?? 1
  return {
    language,
    lines: lines.map((line, index) => ({ number: numbered ? at + index : null, text: line })),
    numbered,
  }
}

/** A file's whole text as code: every line numbered from 1, its language by its name. */
export function fileCode(path: string, text: string): CodeText {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  if (lines.length > 1 && lines.at(-1) === '') lines.pop()
  return {
    language: languageOf(path),
    lines: lines.map((line, index) => ({ number: index + 1, text: line })),
    numbered: true,
  }
}

export interface CodeHint {
  /** The file the call is about, for its language. */
  readonly path: string | null
  /** Where in it the text starts, when the call says. */
  readonly line: number | null
  /** The call read a file: its text is the file's even without a fence. */
  readonly read: boolean
}

/** A tool body's text as code, when it is code: one fenced block, or a read's whole text. */
export function toolCode(markdown: string, hint: CodeHint): CodeText | null {
  const fence = unfence(markdown)
  if (!fence && !hint.read) return null
  const language = fence?.language ?? (hint.path ? languageOf(hint.path) : null)
  return codeText(fence?.text ?? markdown, language, hint.read ? hint.line : null)
}
