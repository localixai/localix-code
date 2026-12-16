/**
 * The sections of the one Settings (TERM-121) and how a way into it asks for one. Every place
 * that opens something to set (the gear, ⋯'s Plan Usage, Agents and Machines, localixd in the
 * foot, the crumbs' Machines…) asks Settings for its section here and opens the one Settings tab;
 * none opens a tab of its own. The section shown lives here, so Settings opened again opens where
 * it was; an ask carries a number, so asking for the same section again still brings it forward
 * (the machine in use's page, from localixd in the foot), and a pick in the list is an ask too.
 * Narrow (a phone), a section's page stands over the list; whether it does lives here too, so the
 * phone's Back takes it off before Settings itself (`phone-work.ts`). So does the way down the
 * section's own pages (a machine, its Log), which a phone's top line names in place of the
 * section's head, its Back one step up.
 */
import { useSyncExternalStore } from 'react'

import type { IconName } from '../lib/icon-names.ts'
import type { AppPage } from '../slots.tsx'
import type { PanelHead } from './panel-head.tsx'

export const SETTINGS_PLACES = [
  'account',
  'machines',
  'agents',
  'usage',
  'general',
  'appearance',
  'terminal',
  'keyboard',
  'about',
] as const
export type SettingsPlace = (typeof SETTINGS_PLACES)[number]

/** How a section reads in the list and over its page. */
export interface PlaceWords {
  readonly label: string
  readonly icon: IconName
  /** The line under its title. */
  readonly lead: string
  /** The list's group it stands in. */
  readonly group: 'Account' | 'App'
  /** More words its search finds it by. */
  readonly words: string
}

export const PLACE_WORDS: { readonly [P in SettingsPlace]: PlaceWords } = {
  account: {
    label: 'Localix Account',
    icon: 'person',
    lead: 'The account your machines and devices belong to.',
    group: 'Account',
    words: 'sign in out email profile',
  },
  machines: {
    label: 'Machines',
    icon: 'computer',
    lead: 'The computers and servers your agents run on.',
    group: 'Account',
    words: 'localixd computer server device restart log add',
  },
  agents: {
    label: 'Agents',
    icon: 'sparkle',
    lead: 'The agents chats can run on the machine in use, and where to add more.',
    group: 'Account',
    words: 'harness registry sign in claude codex model',
  },
  usage: {
    label: 'Plan Usage',
    icon: 'pulse',
    lead: 'How much of each agent’s plan is used, and when it resets.',
    group: 'Account',
    words: 'limits quota plan',
  },
  general: {
    label: 'General',
    icon: 'gear',
    lead: 'How chats behave, kept by the machine for every device.',
    group: 'App',
    words: 'chat enter thoughts context commit starred models agent access finished commands',
  },
  appearance: {
    label: 'Appearance',
    icon: 'eye',
    lead: 'How this window looks. Kept on this device.',
    group: 'App',
    words: 'theme dark light font size transparency',
  },
  terminal: {
    label: 'Terminal',
    icon: 'terminal',
    lead: 'How the terminals take the keys and draw code.',
    group: 'App',
    words: 'option meta ligatures',
  },
  keyboard: {
    label: 'Keyboard',
    icon: 'code',
    lead: 'Every shortcut, and the keys that press it.',
    group: 'App',
    words: 'shortcuts keys',
  },
  about: {
    label: 'About',
    icon: 'info',
    lead: 'This app’s version and its updates.',
    group: 'App',
    words: 'version update licence',
  },
}

/** The section each of the older ways in leads to. */
const PLACE_FOR: { readonly [P in AppPage]: SettingsPlace | null } = {
  settings: null,
  usage: 'usage',
  agents: 'agents',
  machines: 'machines',
  daemon: 'machines',
}

/** The section Settings shows, whether Machines opens on the machine in use or on another by its
 *  id, and the ask's number. */
export interface SettingsAt {
  readonly place: SettingsPlace
  readonly here: boolean
  /** Machines: the machine whose page it opens on; null for the list (or `here`). */
  readonly machine: string | null
  readonly n: number
}

let at: SettingsAt = { place: 'general', here: false, machine: null, n: 0 }
// Narrow, whether the section's page stands over the list: each ask puts it there, Back and the
// page's ‹ take it off, and Settings opened with no section asked for opens on its list.
let over = false
// The way down the shown section's pages; [] at the section itself.
const NO_PATH: readonly PanelHead[] = []
let path = NO_PATH
const listeners = new Set<() => void>()

/** Shows `place` in Settings (`here`: the machine in use's page, where the place is Machines). */
export function askSettings(place: SettingsPlace, here = false): void {
  at = { ...at, place, here, machine: null, n: at.n + 1 }
  over = true
  tell()
}

/** Puts the section's page over the list (narrow) or takes it off, back to the list. */
export function putSectionOver(next: boolean): void {
  if (over === next) return
  over = next
  tell()
}

/** Puts the way down the section's pages, as its head claims it; [] as the section shows itself. */
export function putSectionPath(next: readonly PanelHead[]): void {
  if (path === next) return
  path = next.length === 0 ? NO_PATH : next
  tell()
}

/** Shows a machine's own page in Settings' Machines, by its id. */
export function askMachine(id: string): void {
  at = { place: 'machines', here: false, machine: id, n: at.n + 1 }
  over = true
  tell()
}

function tell(): void {
  for (const listener of listeners) listener()
}

/** Asks Settings for what an older way in (`page`) leads to; Settings itself keeps its section. */
export function askSettingsFor(page: AppPage): void {
  const place = PLACE_FOR[page]
  if (place !== null) askSettings(place, page === 'daemon')
  else putSectionOver(false)
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The section Settings shows, as it follows each ask. */
export function useSettingsAt(): SettingsAt {
  return useSyncExternalStore(
    subscribe,
    () => at,
    () => at,
  )
}

/** Narrow, whether the section's page stands over the list. */
export function useSectionOver(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => over,
    () => false,
  )
}

/** The way down the shown section's pages, for a top line that names the page shown. */
export function useSectionPath(): readonly PanelHead[] {
  return useSyncExternalStore(
    subscribe,
    () => path,
    () => NO_PATH,
  )
}
