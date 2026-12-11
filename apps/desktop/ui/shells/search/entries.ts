//! What the window's search can find, read from what the strip was told: the project's sessions
//! (S), the projects (its places), the commands of the shortcut table with their keys as Settings
//! sets them. Each entry says what it is, how it is drawn and the one strip message that opens
//! it; none is a copy of an owner's list.
import { counted, rank, type Found as Ranked } from '@localix-code/view/search'

interface Tab {
  key: string
  kind: string
  title: string
  work?: string
  picture?: string
  group: string
  of?: string
  waits?: string
}
interface Place {
  key: string
  name: string
  folder: string
  marked?: boolean
}
interface Command {
  id: string
  title: string
  group: string
  does: string
}

export interface Told {
  tabs: Tab[]
  shown: string | null
  project: string
  places: Place[]
  commands: Command[]
  keys: Record<string, string>
}

export type Look = { readonly tab: Tab } | { readonly glyph: string }

export const SCOPES = ['Sessions', 'Commands', 'Projects'] as const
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

export type Found = Ranked<Entry>

/** The glyph a command draws, by what it opens. */
const COMMAND_GLYPHS: Record<string, string> = {
  'new-page': 'web',
  address: 'web',
  reload: 'web',
  back: 'web',
  forward: 'web',
  outside: 'web',
  'new-terminal': 'term',
  'new-work-session': 'term',
  board: 'board',
  settings: 'settings',
  'open-folder': 'folder',
  'switch-project': 'folder',
  'close-project': 'folder',
  search: 'search',
  'find-tab': 'search',
  'find-text': 'search',
  'find-next': 'search',
  'find-previous': 'search',
  'close-tab': 'close',
  quit: 'close',
}

const home = (folder: string) =>
  folder.replace(/^\/Users\/[^/]+/, '~').replace(/^\/home\/[^/]+/, '~')

function sessions(told: Told): Entry[] {
  const ours = told.tabs.filter(
    (tab) => (tab.group === told.project || tab.group === '') && !tab.of,
  )
  return ours.map((tab) => ({
    id: `s ${tab.key}`,
    scope: 'Sessions' as const,
    title: tab.work || tab.title || 'New Tab',
    detail: '',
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

const projects = (told: Told): Entry[] =>
  told.places.map((place, at) => ({
    id: `p ${place.key}`,
    scope: 'Projects' as const,
    title: place.name,
    detail: home(place.folder) + (place.key === told.project ? ' · open' : ''),
    look: { glyph: 'folder' },
    does: `project ${at}`,
  }))

/** Every entry, sessions first. `kinds` names, by what a command does, the kind whose tab it opens (its glyph). */
export function entries(told: Told, kinds: Record<string, string> = {}): Entry[] {
  return [...sessions(told), ...commands(told, kinds), ...projects(told)]
}

/** The entries that answer `query`, best first; on a tie, the list's own order. */
export const search = (all: readonly Entry[], query: string): Found[] => rank(all, query)

/** How many of `found` each scope holds. */
export const counts = (found: readonly Found[]): Record<Scope | 'All', number> =>
  counted(found, SCOPES)
