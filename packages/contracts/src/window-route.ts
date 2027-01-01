/**
 * The place a window shows, named by its address's fragment the same in a browser and in the
 * app's web view: the machine, the project open on it, the chat in front, and Settings over it
 * with its section and, in Computers, a computer's page. One type, one reader and one writer; the
 * grammar is in `docs/windows.md` (Addresses):
 *
 *   #/machines/<machine>/projects/<project>/chats/<chat>/settings/<section>/<machine | this>
 *
 * each part optional, in that order. A project is named by the opaque key its address was minted
 * with, never its folder (`apps/web` `machine-location.ts`), so no path of the person's is in an
 * address. The fragment is outside input: a part not ours, out of order or twice, a value no id
 * holds, or an address past `MAX_ADDRESS` refuses the whole; a section that does not exist is
 * Settings' list, and a page under a section that has none is dropped.
 */
import type { SessionId } from './brand.ts'
import { sessionId } from './brand.ts'

/** Settings' sections, in the order its list shows them. */
export const SETTINGS_SECTIONS = [
  'account',
  'computers',
  'agents',
  'usage',
  'general',
  'appearance',
  'voice',
  'terminal',
  'keyboard',
  'small-window',
  'about',
] as const
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]

/** Settings over the window: its section (null: its list) and, in Computers, whose page: the
 *  machine with this id, or the machine in use's (`here`). */
export interface SettingsRoute {
  readonly section: SettingsSection | null
  readonly machine: string | null
  readonly here: boolean
}

/** A window's place; null for each part it does not name. */
export interface WindowRoute {
  readonly machine: string | null
  readonly project: string | null
  readonly chat: SessionId | null
  readonly settings: SettingsRoute | null
}

export const NO_PLACE: WindowRoute = { machine: null, project: null, chat: null, settings: null }
/** The longest address read: three ids and Settings' page with room to spare. */
export const MAX_ADDRESS = 640
/** What an id or a key holds: letters, digits, `_` and `-`, with at most one internal `:` for a
 *  scoped machine key (`phone:…`, `account:…`); no path, no scheme (`foo:`), no escape. */
const ID = /^[A-Za-z0-9_-]+(?::[A-Za-z0-9_-]+)?$/
/** Whether `text` can be an id or a key in an address. */
export const isRouteId = (text: string): boolean => text.length <= 128 && ID.test(text)

/** The machine in use's page in Computers. */
const HERE = 'this'
const PARTS = ['machines', 'projects', 'chats'] as const

/** A section's name before it was renamed, read as the section it is now: an address kept from
 *  then (a bookmark, a window's kept place) still opens, and is written anew in the new name. */
const RENAMED: Readonly<Record<string, SettingsSection>> = { machines: 'computers' }

const sectionOf = (value: string | undefined): SettingsSection | null => {
  if (value === undefined) return null
  if ((SETTINGS_SECTIONS as readonly string[]).includes(value)) return value as SettingsSection
  return RENAMED[value] ?? null
}

/** Settings from the parts after `settings`; null where they do not read. */
function settingsOf(rest: readonly string[]): SettingsRoute | null {
  const [named, page, ...more] = rest
  if (more.length > 0 || (page !== undefined && !isRouteId(page))) return null
  const section = sectionOf(named)
  if (section !== 'computers' || page === undefined) return { section, machine: null, here: false }
  return page === HERE
    ? { section, machine: null, here: true }
    : { section, machine: page, here: false }
}

/** The ids the parts before Settings name, and where Settings' parts begin; null where a part
 *  is not ours, comes out of order or twice, or names what no id holds. */
function idsOf(parts: readonly string[]): { ids: Record<string, string>; at: number } | null {
  const ids: Record<string, string> = {}
  let at = 0
  let after = -1
  while (at < parts.length && parts[at] !== 'settings') {
    const [name, value] = [parts[at], parts[at + 1]]
    const order = PARTS.indexOf(name as (typeof PARTS)[number])
    if (order <= after || value === undefined || !isRouteId(value)) return null
    ids[name as string] = value
    after = order
    at += 2
  }
  return { ids, at }
}

/** The place `address` (a fragment, with its `#`) names; null for none, or one refused. */
export function readRoute(address: string): WindowRoute | null {
  const text = address.startsWith('#') ? address.slice(1) : address
  if (text === '' || text.length > MAX_ADDRESS || !text.startsWith('/')) return null
  const parts = text === '/' ? [] : text.slice(1).split('/')
  const found = idsOf(parts)
  if (found === null) return null
  const settings = found.at < parts.length ? settingsOf(parts.slice(found.at + 1)) : null
  if (found.at < parts.length && settings === null) return null
  const { machines = null, projects = null, chats } = found.ids
  return {
    machine: machines,
    project: projects,
    chat: chats === undefined ? null : sessionId(chats),
    settings,
  }
}

/** The address that names `route`, with its `#`; empty for no place at all. */
export function writeRoute(route: WindowRoute): string {
  const parts: string[] = []
  if (route.machine !== null && isRouteId(route.machine)) parts.push('machines', route.machine)
  if (route.project !== null && isRouteId(route.project)) parts.push('projects', route.project)
  if (route.chat !== null && isRouteId(route.chat)) parts.push('chats', route.chat)
  const { settings } = route
  if (settings !== null) {
    parts.push('settings')
    if (settings.section !== null) parts.push(settings.section)
    if (settings.machine !== null && isRouteId(settings.machine)) parts.push(settings.machine)
    else if (settings.here) parts.push(HERE)
  }
  return parts.length === 0 ? '' : `#/${parts.join('/')}`
}
