//! The chat's window, as the host's intents use it: the asks the window answers by id (`exists`:
//! which written paths are on the disk; `context`: what a source holds now, as a message goes),
//! and what it tells unasked (`editor`: the session's open file and its selection, or null;
//! `sources`: the uncommitted changes, the session's terminal, the newest commits, the project's
//! board's cards and the one open on it). An ask is a
//! message with `llx` in it, which the window keeps and never passes to localixd.
import type { ContextRef } from '@localix-code/contracts'
import type { MentionCard } from '@localix-code/runtime'
import { readGit, type AppGit } from './branches'

/** A path the window found: where it is and whether it is a folder. */
export interface Found {
  readonly path: string
  readonly folder: boolean
}

/** The session's open file, and its selection's lines and text when there is one. */
export interface Editor {
  readonly path: string
  readonly lines: { readonly start: number; readonly end: number } | null
  readonly text: string | null
}

/** What the person can attach besides files, as the window last told it. */
export interface Sources {
  readonly changes: number
  readonly folder: string
  readonly terminal: string | null
  /** The newest commits, each with when it was committed, in seconds since 1970 (null: not told). */
  readonly commits: readonly { readonly sha: string; readonly subject: string; readonly when: number | null }[]
  /** The project's Git for the chips over the composer; null where it is no repository. */
  readonly git: AppGit | null
  /** The project's board: its cards as the board orders them, and the one open on it (its id). */
  readonly board: { readonly cards: readonly MentionCard[]; readonly open: string | null }
}

type Ask = { readonly llx: string } & Readonly<Record<string, unknown>>
type Told = Readonly<Record<string, unknown>>

const NO_BOARD: Sources['board'] = { cards: [], open: null }
const NO_SOURCES: Sources = { changes: 0, folder: '', terminal: null, commits: [], git: null, board: NO_BOARD }
const told = (value: unknown): Told =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Told) : {}
const text = (value: unknown): string | null => (typeof value === 'string' ? value : null)

function readEditor(data: unknown): Editor | null {
  const said = told(data)
  const path = text(said.path)
  if (!path) return null
  const lines = told(said.lines)
  const start = Number(lines.start)
  const end = Number(lines.end ?? lines.start)
  const span = Number.isInteger(start) && start >= 1 ? { start, end: Number.isInteger(end) && end >= start ? end : start } : null
  return { path, lines: span, text: text(said.text) }
}

function readBoard(data: unknown): Sources['board'] {
  const said = told(data)
  const cards = (Array.isArray(said.cards) ? said.cards : []).map(told)
    .filter((card) => typeof card.id === 'string' && typeof card.title === 'string')
    .map((card) => ({ id: String(card.id), title: String(card.title), column: text(card.column) ?? '' }))
  return { cards, open: text(said.open) }
}

function readSources(data: unknown): Sources {
  const said = told(data)
  const changes = told(said.changes)
  const count = Number(changes.count)
  const commits = (Array.isArray(said.commits) ? said.commits : []).map(told)
    .filter((commit) => typeof commit.sha === 'string' && commit.sha.length >= 4)
    .map((commit) => ({ sha: String(commit.sha), subject: String(commit.subject ?? ''),
      when: Number.isFinite(Number(commit.when)) && commit.when !== null ? Number(commit.when) : null }))
  return {
    changes: Number.isFinite(count) && count > 0 ? Math.floor(count) : 0,
    folder: text(changes.folder) ?? '',
    terminal: text(told(said.terminal).title),
    commits,
    git: readGit(said.git),
    board: readBoard(said.board),
  }
}

/**
 * What the chat sits beside, as the composer offers it when no file is open: the card open on
 * the project's board, else the session's terminal; null with neither.
 */
export function sightOf(sources: Sources): ContextRef | null {
  const open = sources.board.cards.find((card) => card.id === sources.board.open)
  if (open) return { kind: 'card', card: open.id, label: open.title }
  return sources.terminal === null ? null : { kind: 'terminal', terminal: sources.terminal }
}

export function createWindow(send: (ask: Ask) => void) {
  let next = 1
  const waiting = new Map<unknown, { resolve: (data: Told) => void; reject: (error: Error) => void }>()
  let editor: Editor | null = null
  let sources = NO_SOURCES
  const ask = (what: Ask): Promise<Told> => {
    const id = next++
    send({ ...what, id })
    return new Promise((resolve, reject) => waiting.set(id, { resolve, reject }))
  }
  const answered = (data: unknown) => {
    const said = told(data)
    const asked = waiting.get(said.id)
    waiting.delete(said.id)
    asked?.resolve(said)
  }
  return {
    /** Which of `paths` (from `base` when not whole) are there; null for each that is not. */
    async exists(paths: readonly string[], base: string | null): Promise<Record<string, Found | null>> {
      const hits = told((await ask({ llx: 'exists', paths, base })).hits)
      return Object.fromEntries(paths.map((path) => {
        const hit = told(hits[path])
        const at = text(hit.path)
        return [path, at ? { path: at, folder: hit.kind === 'folder' } : null]
      }))
    },
    /** What the chip `ref` points at holds now, as every host reads it; rejected with why not. */
    async context(ref: ContextRef): Promise<string> {
      const said = await ask({ llx: 'context', ref })
      const gathered = text(said.text)
      if (gathered === null) throw new Error(text(said.error) ?? 'The window gave nothing.')
      return gathered
    },
    editor: () => editor,
    sources: () => sources,
    /** One frame of the window's; false when it is not this side's. */
    frame(name: string, data: unknown): boolean {
      if (name === 'exists' || name === 'context') answered(data)
      else if (name === 'editor') editor = readEditor(data)
      else if (name === 'sources') sources = readSources(data)
      else return false
      return true
    },
    /** A new link: what was asked of the last one is not answered. */
    reset() {
      for (const asked of waiting.values()) asked.reject(new Error('The chat linked again.'))
      waiting.clear()
    },
  }
}

export type ChatWindow = ReturnType<typeof createWindow>
