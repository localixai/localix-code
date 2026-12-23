/**
 * The order of the `@` list, pure. With text typed, rows sit by group (open editors, files,
 * folders, context, symbols); within a group a row whose name starts with what was typed comes
 * first, then one whose name contains it, then a fuzzy match, shorter paths first. Nothing typed
 * keeps the order the rows were given in. Each row once, each group within its cap. Inside a
 * level (`filterLevel`), typed text only filters, keeping the level's order.
 */
import type { ContextRef, Suggestion, SuggestionGroup } from '@localix-code/contracts'

import { fuzzyMatches } from './mention-glob.ts'

const GROUP_CAPS: Readonly<Record<SuggestionGroup, number>> = {
  kinds: 10,
  editors: 5,
  context: 12,
  files: 30,
  folders: 10,
  symbols: 12,
  git: 60,
  sessions: 30,
  github: 30,
}

type RefPaths = {
  readonly [K in ContextRef['kind']]: (ref: Extract<ContextRef, { readonly kind: K }>) => string
}

const REF_PATH: RefPaths = {
  file: (ref) => ref.path,
  folder: (ref) => ref.path,
  selection: (ref) => ref.path,
  symbol: (ref) => ref.path,
  problems: (ref) => ref.path ?? '',
  terminal: (ref) => ref.terminal,
  changes: (ref) => ref.folder,
  commit: (ref) => ref.hash,
  branch: (ref) => ref.base,
  session: (ref) => ref.label,
  issue: (ref) => ref.label,
  pull: (ref) => ref.label,
  page: (ref) => ref.url,
  element: (ref) => ref.page.url,
  card: (ref) => ref.label,
  view: (ref) => ref.label,
}

/** The path a row points at, for the order; a row that only leads somewhere has its scope. */
function rowPath(row: Suggestion): string {
  if (row.ref === null) return row.scope ?? row.label
  const path = REF_PATH[row.ref.kind] as (ref: ContextRef) => string
  return path(row.ref)
}

/** One key per distinct ref. */
function refKey(ref: ContextRef): string {
  return JSON.stringify(ref)
}

/** One key per distinct row: its ref, else where it leads. */
function rowKey(row: Suggestion): string {
  return row.ref === null ? `scope:${row.scope ?? row.label}` : refKey(row.ref)
}

/** Rows matched only by a word of their own name: a fuzzy match would find them everywhere. */
const WORDS_ONLY: ReadonlySet<SuggestionGroup> = new Set(['context', 'kinds'])
/** Rows matched by their text (a commit's subject or hash, a chat's title, an issue's number). */
const TEXT_ONLY: ReadonlySet<SuggestionGroup> = new Set(['git', 'sessions', 'github'])

/** Whether each typed word starts a word of `label` ("prob" → "Problems in a.ts"). */
function wordPrefixes(wanted: string, label: string): boolean {
  const words = label.toLowerCase().split(/[^\p{L}\p{N}]+/u)
  return wanted.split(/\s+/).every((part) => words.some((word) => word.startsWith(part)))
}

/**
 * Lower is better: 0 the name starts with the text, 1 contains it, 2 fuzzy; null no match. A
 * context row (problems, a terminal, changes) matches only by a word of its own name, never
 * fuzzily, so "steps" does not find "Problems".
 */
export function matchRank(text: string, suggestion: Suggestion): number | null {
  const wanted = text.trim().toLowerCase()
  if (wanted.length === 0) return 0
  const name = suggestion.label.toLowerCase()
  if (name.startsWith(wanted)) return 0
  if (WORDS_ONLY.has(suggestion.group)) return wordPrefixes(wanted, name) ? 1 : null
  if (TEXT_ONLY.has(suggestion.group)) {
    return name.includes(wanted) || suggestion.detail.toLowerCase().includes(wanted) ? 1 : null
  }
  if (name.includes(wanted)) return 1
  const full = suggestion.detail.length > 0 ? `${suggestion.detail}/${suggestion.label}` : name
  return fuzzyMatches(wanted, name) || fuzzyMatches(wanted, full) ? 2 : null
}

/** With text typed, what matched by name comes before the context rows. */
const TYPED_ORDER: readonly SuggestionGroup[] = [
  'editors',
  'files',
  'folders',
  'context',
  'symbols',
]

interface Ranked {
  readonly suggestion: Suggestion
  readonly group: number
  readonly rank: number
  readonly length: number
  readonly index: number
}

function compare(a: Ranked, b: Ranked): number {
  return a.group - b.group || a.rank - b.rank || a.length - b.length || a.index - b.index
}

/** The rows that match `text`, ordered and capped; with nothing typed, the order given is kept. */
export function rankSuggestions(
  text: string,
  rows: readonly Suggestion[],
  caps: Readonly<Record<SuggestionGroup, number>> = GROUP_CAPS,
): readonly Suggestion[] {
  const typed = text.trim().length > 0
  const ranked: Ranked[] = []
  rows.forEach((suggestion, index) => {
    const rank = matchRank(text, suggestion)
    if (rank === null) return
    ranked.push({
      suggestion,
      group: typed ? TYPED_ORDER.indexOf(suggestion.group) : 0,
      rank: typed ? rank : 0,
      length: typed ? rowPath(suggestion).length : 0,
      index,
    })
  })
  const seen = new Set<string>()
  const counts = new Map<SuggestionGroup, number>()
  const out: Suggestion[] = []
  for (const { suggestion } of ranked.toSorted(compare)) {
    const key = rowKey(suggestion)
    const count = counts.get(suggestion.group) ?? 0
    if (seen.has(key) || count >= caps[suggestion.group]) continue
    seen.add(key)
    counts.set(suggestion.group, count + 1)
    out.push(suggestion)
  }
  return out
}

/** A level's rows that match `text`, in the level's own order within each match rank. */
export function filterLevel(text: string, rows: readonly Suggestion[]): readonly Suggestion[] {
  if (text.trim().length === 0) return rows
  return rows
    .map((row, index) => ({ row, index, rank: matchRank(text, row) }))
    .filter(
      (entry): entry is { row: Suggestion; index: number; rank: number } => entry.rank !== null,
    )
    .toSorted((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.row)
}
