//! What the window's search can find, read from what the strip was told: the project's sessions
//! (S), the projects (its places), the commands of the shortcut table with their keys as Settings
//! sets them, and the coding agents installed (AG). Each entry says what it is, how it is drawn
//! and the one strip message that opens it; none is a copy of an owner's list.
import { contains, match, type Range } from './match'

export interface Tab {
  key: string; kind: string; title: string; name?: string; work?: string; agent?: string
  picture?: string; group: string; of?: string; waits?: string
}
export interface Place { key: string; name: string; folder: string; marked?: boolean }
export interface Command { id: string; title: string; group: string; does: string }
export interface Agent { id: string; name: string }

export interface Told {
  tabs: Tab[]; shown: string | null; project: string; places: Place[]
  commands: Command[]; keys: Record<string, string>; agents: Agent[]
}

export type Look =
  | { readonly tab: Tab }
  | { readonly glyph: string }
  | { readonly agent: string }

export const SCOPES = ['Sessions', 'Commands', 'Projects', 'Agents'] as const
export type Scope = (typeof SCOPES)[number]

export interface Entry {
  readonly id: string
  readonly scope: Scope
  readonly title: string
  readonly detail: string
  readonly look: Look
  /** The shortcut's keys, as Settings shows them. */
  readonly keys?: string
  /** What the strip is told when it is chosen. */
  readonly does: string
  /** Something waits for the person there. */
  readonly waits?: string
}

export interface Found extends Entry { readonly score: number; readonly ranges: readonly Range[] }

/** The glyph a command draws, by what it opens. */
const COMMAND_GLYPHS: Record<string, string> = {
  'new-page': 'web', address: 'web', reload: 'web', back: 'web', forward: 'web', outside: 'web',
  'new-terminal': 'term', 'new-work-session': 'term', board: 'board', settings: 'settings',
  'open-folder': 'folder', 'switch-project': 'folder', 'close-project': 'folder',
  search: 'search', 'find-tab': 'search', 'find-text': 'search', 'find-next': 'search',
  'find-previous': 'search', 'close-tab': 'close', quit: 'close',
}

const home = (folder: string) => folder.replace(/^\/Users\/[^/]+/, '~').replace(/^\/home\/[^/]+/, '~')

function sessions(told: Told): Entry[] {
  const ours = told.tabs.filter((tab) => (tab.group === told.project || tab.group === '') && !tab.of)
  return ours.map((tab) => ({
    id: `s ${tab.key}`,
    scope: 'Sessions' as const,
    title: tab.work || tab.name || tab.title || 'New Tab',
    detail: tab.work ? tab.name || '' : tab.agent ? tab.title : '',
    look: { tab },
    does: `show ${tab.key}`,
    ...(tab.waits ? { waits: tab.waits } : {}),
  }))
}

function commands(told: Told, kinds: Record<string, string>): Entry[] {
  return told.commands.map((command) => {
    const keys = told.keys[command.id]
    return {
      id: `c ${command.id}`,
      scope: 'Commands' as const,
      title: command.title,
      // A menu names no group beside its items; the keys say the rest.
      detail: '',
      look: { glyph: COMMAND_GLYPHS[command.id] || kinds[command.does] || 'plus' },
      does: command.does,
      ...(keys ? { keys } : {}),
    }
  })
}

const projects = (told: Told): Entry[] => told.places.map((place, at) => ({
  id: `p ${place.key}`,
  scope: 'Projects' as const,
  title: place.name,
  detail: home(place.folder) + (place.key === told.project ? ' · open' : ''),
  look: { glyph: 'folder' },
  does: `project ${at}`,
}))

const agents = (told: Told): Entry[] => told.agents.map((agent) => ({
  id: `a ${agent.id}`,
  scope: 'Agents' as const,
  title: `New ${agent.name}`,
  detail: '',
  look: { agent: agent.id },
  does: `agent ${agent.id}`,
}))

/** Every entry, sessions first. `kinds` names, by what a command does, the kind whose tab it opens (its glyph). */
export function entries(told: Told, kinds: Record<string, string> = {}): Entry[] {
  return [...sessions(told), ...commands(told, kinds), ...projects(told), ...agents(told)]
}

/** The entries that answer `query`, best first; on a tie, the list's own order. */
export function search(all: readonly Entry[], query: string): Found[] {
  const found: Found[] = []
  for (const entry of all) {
    const hit = match(query, entry.title)
    // The detail (a folder, an agent's words) answers only with whole words: scattered letters
    // would find nearly anything in a sentence.
    if (hit) found.push({ ...entry, score: hit.score, ranges: hit.ranges })
    else if (contains(query, `${entry.title} ${entry.detail}`)) found.push({ ...entry, score: 20, ranges: [] })
  }
  return found.map((entry, at) => [entry, at] as const)
    .sort(([a, i], [b, j]) => b.score - a.score || i - j).map(([entry]) => entry)
}

/** How many of `found` each scope holds. */
export function counts(found: readonly Found[]): Record<Scope | 'All', number> {
  const out = { All: found.length, Sessions: 0, Commands: 0, Projects: 0, Agents: 0 }
  for (const entry of found) out[entry.scope]++
  return out
}
