/**
 * Reading subjects and file paths out of a tool call's raw JSON input across harnesses (snake_case,
 * camelCase, PascalCase, and inputs cut at core's 8 KiB bound). Used by `tool-face.ts` for the
 * tool's summary line and by `tool-body.tsx` to list touched files when the harness sent no
 * `locations`.
 */
import type { ToolItem, ToolKind, ToolLocation } from '@localix-code/contracts'

import { bareSpans, isPathLike, splitLines } from './linkify.ts'

/** Normalized key names (`key.toLowerCase().replaceAll('_', '')`), in subject priority order. */
const SUBJECT_KEYS: readonly string[] = [
  'command',
  'commandline',
  'cmd',
  'script',
  'filepath',
  'path',
  'targetfile',
  'targetpath',
  'absolutepath',
  'file',
  'filename',
  'source',
  'destination',
  'pattern',
  'query',
  'url',
  'uri',
  'searchpath',
  'directorypath',
  'directory',
  'description',
  'toolsummary',
]

const COMMAND_KEYS: ReadonlySet<string> = new Set(['command', 'commandline', 'cmd', 'script'])

/** Keys whose string value names a file path rather than a command or query. */
const FILE_KEYS: ReadonlySet<string> = new Set([
  'filepath',
  'path',
  'targetfile',
  'targetpath',
  'absolutepath',
  'file',
  'filename',
  'oldpath',
  'newpath',
  'source',
  'destination',
])

const FILE_LIST_KEYS: ReadonlySet<string> = new Set(['paths', 'files'])

const LINE_KEYS: readonly string[] = ['line', 'startline', 'linenumber']

/** Tool kinds whose title or primary subject names a file. */
const FILE_KINDS: { readonly [K in ToolKind]: boolean } = {
  read: true,
  edit: true,
  delete: true,
  move: true,
  search: false,
  execute: false,
  think: false,
  fetch: false,
  switch_mode: false,
  other: false,
}

const STRING_FIELD = /"([A-Za-z_][A-Za-z0-9_]*)"\s*:\s*"((?:[^"\\]|\\.)*)"/g
const NUMBER_FIELD = /"([A-Za-z_][A-Za-z0-9_]*)"\s*:\s*(\d+)/g

const norm = (key: string): string => key.toLowerCase().replaceAll('_', '')

interface ParsedInput {
  readonly strings: ReadonlyMap<string, string>
  readonly lists: ReadonlyMap<string, readonly string[]>
  readonly numbers: ReadonlyMap<string, number>
}

const EMPTY_INPUT: ParsedInput = {
  strings: new Map(),
  lists: new Map(),
  numbers: new Map(),
}

function unquote(raw: string): string | null {
  try {
    const value: unknown = JSON.parse(`"${raw}"`)
    return typeof value === 'string' ? value : null
  } catch {
    return null
  }
}

function parseTruncated(input: string): ParsedInput {
  const strings = new Map<string, string>()
  const numbers = new Map<string, number>()
  for (const match of input.matchAll(STRING_FIELD)) {
    const key = match[1]
    const raw = match[2]
    if (!key || raw === undefined) continue
    const decoded = unquote(raw)
    if (decoded !== null) {
      const k = norm(key)
      if (!strings.has(k)) strings.set(k, decoded)
    }
  }
  for (const match of input.matchAll(NUMBER_FIELD)) {
    const key = match[1]
    const raw = match[2]
    if (!key || !raw) continue
    const k = norm(key)
    if (!numbers.has(k)) numbers.set(k, Number(raw))
  }
  return { strings, lists: new Map(), numbers }
}

function recordField(
  out: {
    strings: Map<string, string>
    lists: Map<string, readonly string[]>
    numbers: Map<string, number>
  },
  key: string,
  value: unknown,
): void {
  const k = norm(key)
  if (typeof value === 'string') {
    if (value !== '' && !out.strings.has(k)) out.strings.set(k, value)
    return
  }
  if (typeof value === 'number') {
    if (Number.isFinite(value) && !out.numbers.has(k)) out.numbers.set(k, value)
    return
  }
  if (Array.isArray(value) && !out.lists.has(k)) {
    const items = value.filter((item): item is string => typeof item === 'string' && item !== '')
    if (items.length > 0) out.lists.set(k, items)
  }
}

/** Reads top-level string, string-array, and number fields from `input`, tolerating truncated JSON. */
function parseToolInput(input: string | null): ParsedInput {
  if (!input) return EMPTY_INPUT
  try {
    const parsed: unknown = JSON.parse(input)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return EMPTY_INPUT
    const out = {
      strings: new Map<string, string>(),
      lists: new Map<string, readonly string[]>(),
      numbers: new Map<string, number>(),
    }
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      recordField(out, key, value)
    }
    return out
  } catch {
    return parseTruncated(input)
  }
}

/** Every field of a call's `input` as it came, and whether that is all of it: an input cut at
 *  core's bound no longer reads as JSON, and what it lost is not known. */
export function inputFields(input: string | null): {
  readonly fields: readonly (readonly [name: string, value: unknown])[]
  readonly whole: boolean
} {
  if (!input) return { fields: [], whole: true }
  try {
    const parsed: unknown = JSON.parse(input)
    const named = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
    return { fields: named ? Object.entries(parsed) : [['input', parsed]], whole: true }
  } catch {
    return { fields: [], whole: false }
  }
}

/** Whether a field's name is one a call's subject is taken from (`inputSubjectMatch`). */
export const namesSubject = (name: string): boolean => SUBJECT_KEYS.includes(norm(name))

/** Whether a field's name is one a file's path, or a list of them, is given by. */
export const namesFile = (name: string): boolean => {
  const key = norm(name)
  return FILE_KEYS.has(key) || FILE_LIST_KEYS.has(key) || key === 'movepath'
}

/** Whether the `fields` of a call's input give the command it runs, as a text or word by word. */
export const givesCommand = (fields: readonly (readonly [string, unknown])[]): boolean =>
  fields.some(
    ([name, value]) =>
      COMMAND_KEYS.has(norm(name)) &&
      [value].flat().some((word) => typeof word === 'string' && word.trim() !== ''),
  )

/** The best subject key/value pair from `input`, or null when none is present. */
export function inputSubjectMatch(input: string | null): {
  readonly key: string
  readonly value: string
} | null {
  const parsed = parseToolInput(input)
  for (const key of SUBJECT_KEYS) {
    const value = parsed.strings.get(key)
    if (value !== undefined && value.trim() !== '') return { key, value }
  }
  return null
}

/** The first of the fields `names` that `input` gives as words, whatever case it writes them in. */
export function inputWord(input: string | null, names: readonly string[]): string | null {
  const { strings } = parseToolInput(input)
  return names.map((name) => strings.get(name)).find((value) => value !== undefined) ?? null
}

/** The command `input` gives, when that is its subject; else null. */
export function inputCommand(input: string | null): string | null {
  const match = inputSubjectMatch(input)
  return match && COMMAND_KEYS.has(match.key) ? match.value : null
}

function titlePath(tool: ToolItem): string | null {
  if (!FILE_KINDS[tool.tool]) return null
  const title = tool.title.trim()
  if (!title) return null
  if (isPathLike(title)) return splitLines(title).path
  const rest = title.replace(/^(?:Read|Edit|Write|Delete|Remove|Move|Open)\s+/i, '').trim()
  if (rest !== title && isPathLike(rest)) return splitLines(rest).path
  const span = bareSpans(title)[0]
  return span ? splitLines(span.text).path : null
}

/** How many files the call's diffs changed. */
export const changedFiles = (tool: ToolItem): number =>
  tool.body.reduce((sum, body) => sum + ('files' in body ? body.files.length : 0), 0)

/**
 * The file path a tool call's summary row is about (for drawing its file-type icon), or null
 * when the row is about a command, search pattern, URL, or another non-file subject.
 */
export function toolFilePath(tool: ToolItem): string | null {
  if (tool.tool === 'search' || changedFiles(tool) > 1) return null
  for (const body of tool.body) if ('command' in body && body.command) return null
  const place = tool.locations[0]
  if (place && isPathLike(place.path)) return splitLines(place.path).path
  const match = inputSubjectMatch(tool.input)
  if (match && FILE_KEYS.has(match.key) && isPathLike(match.value)) {
    return splitLines(match.value).path
  }
  return titlePath(tool)
}

/**
 * Every file location a tool call touched: `tool.locations` first, then file paths parsed from
 * `tool.input` (or `tool.title` for file tools) when the harness did not populate `locations`.
 */
export function toolPlaces(tool: ToolItem): readonly ToolLocation[] {
  const out: ToolLocation[] = [...tool.locations]
  const seen = new Set(out.map((place) => place.path))
  const parsed = parseToolInput(tool.input)
  const line =
    LINE_KEYS.map((key) => parsed.numbers.get(key)).find(
      (num): num is number => num !== undefined && num >= 1,
    ) ?? null
  const add = (raw: string, atLine: number | null) => {
    const trimmed = raw.trim()
    if (!isPathLike(trimmed)) return
    const { path, lines } = splitLines(trimmed)
    if (seen.has(path)) return
    seen.add(path)
    out.push({ path, line: lines?.start ?? atLine })
  }
  for (const key of FILE_KEYS) {
    const value = parsed.strings.get(key)
    if (value !== undefined) add(value, out.length === 0 ? line : null)
  }
  for (const key of FILE_LIST_KEYS) {
    for (const value of parsed.lists.get(key) ?? []) add(value, null)
  }
  if (out.length === 0) {
    const fromTitle = titlePath(tool)
    if (fromTitle !== null) add(fromTitle, line)
  }
  return out
}
