/**
 * The sections of the one Settings (TERM-121) and how a way into it asks for one. Every place
 * that opens something to set (the gear, ⋯'s Plan Usage, Agents and Machines, localixd in the
 * foot, the crumbs' Machines…) asks Settings for its section here and opens the one Settings tab;
 * none opens a tab of its own. Where Settings stands is the window's route (`window-router.ts`):
 * its section, the machine page in Machines and, narrow (a phone), its list, each a step a person
 * goes Back from, so a reload, a link, Back and Forward come to it. Settings opened again beside
 * the panes opens on the section it showed last; an ask carries a number, so asking for the same
 * section again still brings it forward (the machine in use's page, from localixd in the foot).
 * The way down a section's own pages below that (a machine's Log), which a phone's top line names
 * in place of the section's head, is claimed by the section's head here.
 */
import type { SettingsRoute } from '@localix-code/contracts'
import { SETTINGS_SECTIONS } from '@localix-code/contracts'
import { useSyncExternalStore } from 'react'

import type { Under } from '../lib/page-back.ts'
import { tellPageUnder } from '../lib/page-back.ts'
import { isPhone } from '../lib/screen.ts'
import { followRoute, goTo, goUp, routeNow } from '../workspace/window-router.ts'

import type { IconName } from '../lib/icon-names.ts'
import type { AppPage } from '../slots.tsx'
import type { PanelHead } from './panel-head.tsx'

export const SETTINGS_PLACES = SETTINGS_SECTIONS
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
    lead: 'The account your computers and devices belong to.',
    group: 'Account',
    words: 'sign in out email profile',
  },
  computers: {
    label: 'Computers',
    icon: 'computer',
    lead: 'The computers your agents run on, and how each one stands.',
    group: 'Account',
    words: 'computer machine server device remote access restart log add remove',
  },
  agents: {
    label: 'Agents',
    icon: 'sparkle',
    lead: 'The agents chats can run on the computer in use, and where to add more.',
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
    lead: 'How chats behave, kept by the computer for every device.',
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
  voice: {
    label: 'Voice',
    icon: 'mic',
    lead: 'Speak a message instead of typing it. The computer turns it into text itself.',
    group: 'App',
    words: 'dictation speech microphone language speak talk download',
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
  'small-window': {
    label: 'Small Window',
    icon: 'small-window',
    lead: 'Your chat, over whichever app you are in.',
    group: 'App',
    words: 'other apps wing mini floating over anywhere shortcut corner full screen',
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
  machines: 'computers',
  daemon: 'computers',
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

/** The section shown last: where Settings opens again beside the panes (a default, no place). */
let last: SettingsPlace = 'general'
let n = 0
let at: SettingsAt = { place: last, here: false, machine: null, n }
let over = false
/** Whether the shown section was entered directly from outside Settings (so Back returns straight
 *  to the chat instead of dropping into Settings' list). */
let directSection = false
// The way down the shown section's pages; [] at the section itself.
const NO_PATH: readonly PanelHead[] = []
let path = NO_PATH
const listeners = new Set<() => void>()

function tell(): void {
  for (const listener of listeners) listener()
}

/** Reads Settings' place from the route again, its readers told where it moved. */
function follow(): void {
  const shown = routeNow().settings
  if (shown?.section) last = shown.section
  const next = {
    place: shown?.section ?? last,
    here: shown?.here ?? false,
    machine: shown?.machine ?? null,
    n,
  }
  const nextOver = shown !== null && shown.section !== null
  if (!nextOver) directSection = false
  if (JSON.stringify(next) === JSON.stringify(at) && nextOver === over) return
  at = next
  over = nextOver
  tell()
}
followRoute(follow)

/** Settings at `target`: a step where Settings was shut, down from Machines to a machine's page,
 *  or (narrow) down from its list to a section; else a change in place. Direct jumps to a section
 *  push one step so Back returns directly to the chat instead of detouring through Settings' list. */
function openAt(target: SettingsRoute): void {
  const now = routeNow()
  const shown = now.settings
  if (shown === null) directSection = target.section !== null
  else if (shown.section === null && target.section !== null) directSection = false
  // A machine's page is a step down from Machines at any width; narrow, a section from the list.
  const toPage = target.machine !== null || target.here
  const deeper =
    shown !== null &&
    ((toPage && shown.machine === null && !shown.here) ||
      (isPhone() && shown.section === null && target.section !== null))
  goTo({ ...now, settings: target }, shown === null || deeper ? 'step' : 'place')
  n += 1
  follow()
}

/** Shows `place` in Settings (`here`: the machine in use's page, where the place is Machines). */
export function askSettings(place: SettingsPlace, here = false): void {
  openAt({ section: place, machine: null, here: place === 'computers' && here })
}

/** What Keyboard is opened to find, until it has opened. */
let keysAsked = ''

/** Shows Keyboard with the shortcuts `query` finds: a setting that has some leads to them there. */
export function askKeys(query: string): void {
  keysAsked = query
  askSettings('keyboard')
}

/** What Keyboard was asked to find, once: opened by its own name it shows every shortcut. */
export const keysToFind = (): string => keysAsked
export const keysFound = (): void => {
  keysAsked = ''
}

/** Narrow, back from the section's page: to Settings' list when entered from it, or straight back
 *  to the chat when jumped to directly; `true` shows the section. */
export function putSectionOver(next: boolean): void {
  const now = routeNow()
  const shown = now.settings
  if (shown === null || next === (shown.section !== null)) return
  if (next) return askSettings(last)
  goUp({
    ...now,
    settings: directSection ? null : { section: null, machine: null, here: false },
  })
}

/** Back from a machine's page in Machines to its list. */
export function leaveMachinePage(): void {
  const now = routeNow()
  const shown = now.settings
  if (shown === null || (shown.machine === null && !shown.here)) return
  goUp({ ...now, settings: { section: 'computers', machine: null, here: false } })
}

/** Puts the way down the section's pages, as its head claims it; [] as the section shows itself. */
export function putSectionPath(next: readonly PanelHead[]): void {
  if (path === next) return
  path = next.length === 0 ? NO_PATH : next
  tell()
}

/** Shows a machine's own page in Settings' Machines, by its id. */
export function askMachine(id: string): void {
  openAt({ section: 'computers', machine: id, here: false })
}

/** Asks Settings for what an older way in (`page`) leads to: Settings itself opens on its list
 *  (narrow) or the section it showed last, or stays where it stands when open. */
export function askSettingsFor(page: AppPage): void {
  const place = PLACE_FOR[page]
  if (place !== null) return askSettings(place, page === 'daemon')
  if (routeNow().settings !== null) {
    if (directSection) {
      directSection = false
      openAt({ section: null, machine: null, here: false })
      return
    }
    return putSectionOver(false)
  }
  openAt({ section: isPhone() ? null : last, machine: null, here: false })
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

/** What a phone's Back from the page Settings shows uncovers (`lib/page-back.ts`): one of the
 *  section's own pages steps back inside it, a section opened from the list goes back to the list,
 *  and the list, or a section opened straight from the chat, goes back to the chat. */
function pageUnder(): Under {
  if (over && path.length > 0) return 'page'
  return over && !directSection ? 'list' : 'chat'
}
tellPageUnder(pageUnder)
