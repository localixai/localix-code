/**
 * How this window looks, as the person sets it in Settings where the host keeps it itself (the
 * web: this browser): the theme, the interface and code fonts, whether the code font joins
 * its ligatures, how clear a window with glass is, and on a phone the text's size and whether the
 * hand's touches play. Kept in the browser's storage, put on the page at once as the root's
 * Appearance and font variables, so every part follows without being told. A setting kept under a
 * key of its own (`keptSetting`: the terminals' font, the shortcuts' chords, the Git list's mode)
 * is owned here too, so every window follows a change made in another one.
 */
import type { VoiceSpeaker } from '@localix-code/contracts'
import { VOICE_SPEAKERS } from '@localix-code/contracts'
import { useSyncExternalStore } from 'react'

import type { ShelfPlace } from './screen-edge.ts'
import { SHELF_PLACES } from './screen-edge.ts'

export const THEMES = ['system', 'light', 'dark'] as const
type Theme = (typeof THEMES)[number]

/** The interface fonts offered: each its words and the stack it puts on the page. */
export const UI_FONTS = {
  system: {
    name: 'System',
    stack: "-apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
  },
  inter: {
    name: 'Inter',
    stack: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  },
} as const
type UiFont = keyof typeof UI_FONTS

/** The code fonts offered; one not installed falls back to the system's monospace. */
export const CODE_FONTS = {
  system: { name: 'System Mono', stack: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace" },
  menlo: { name: 'Menlo', stack: 'Menlo, ui-monospace, monospace' },
  jetbrains: { name: 'JetBrains Mono', stack: "'JetBrains Mono', ui-monospace, monospace" },
  fira: { name: 'Fira Code', stack: "'Fira Code', ui-monospace, monospace" },
  cascadia: { name: 'Cascadia Code', stack: "'Cascadia Code', ui-monospace, monospace" },
} as const
type CodeFont = keyof typeof CODE_FONTS

/**
 * Which Option key is Meta in a terminal on a Mac: with it, Option and a key send ESC and the
 * key, as shells, editors and agents read Alt; the other Option types the layout's characters.
 * Neither by default, as many layouts type @ [ ] { } | \ ~ with Option.
 */
export const OPTION_METAS = ['off', 'left', 'right', 'both'] as const
type OptionMeta = (typeof OPTION_METAS)[number]

/**
 * How clear the window is over its material, where it has one (docs/ui.md "Glass"): the coat
 * the page draws at each level's strength, or solid.
 */
export const GLASS_LEVELS = ['low', 'standard', 'high', 'off'] as const
type GlassLevel = (typeof GLASS_LEVELS)[number]

/** The interface's text, a step smaller or larger than the tokens' (a phone's Settings offers
 *  it): the root's `data-text`, which the token sheet scales the text sizes by. */
export const TEXT_SIZES = ['small', 'default', 'large'] as const
type TextSize = (typeof TEXT_SIZES)[number]

export interface Preferences {
  readonly theme: Theme
  readonly uiFont: UiFont
  readonly codeFont: CodeFont
  readonly ligatures: boolean
  readonly optionMeta: OptionMeta
  readonly glass: GlassLevel
  readonly textSize: TextSize
  /** Whether the hand's touches play, where the host plays them (`feel.ts`). */
  readonly haptics: boolean
  /** Whether the agents of this window's chats reach it (the `window` tool), where a host serves it. */
  readonly agentAccess: boolean
  /**
   * Whether those agents may also work the person's own Chrome (Localix Code for Chrome, through
   * localixd), offered as `browser: "chrome"`; off until chosen, and never without `agentAccess`.
   */
  readonly agentChrome: boolean
  /** Whether the small window over other apps is there, where the host has one; null, nobody has chosen, and it is
   *  (`small-window/switch.ts`). */
  readonly smallWindow: boolean | null
  /** Folded, its shelf is at the edge of the screen all the time; else only while something goes on or waits there. */
  readonly smallCorner: boolean
  /** The edge of the screen it is folded to. */
  readonly smallEdge: ShelfPlace
  /** Its shortcuts work over an app in full screen too; else that app has them (a game). */
  readonly smallFull: boolean
  /** Who answers aloud on a call (`voice/aloud.ts`): silence is the call's own, by its button there. */
  readonly answersBy: VoiceSpeaker
}

export const DEFAULTS: Preferences = {
  theme: 'system',
  uiFont: 'system',
  codeFont: 'system',
  ligatures: true,
  optionMeta: 'off',
  glass: 'standard',
  textSize: 'default',
  haptics: true,
  agentAccess: true,
  agentChrome: false,
  smallWindow: null,
  smallCorner: true,
  smallEdge: 'right',
  smallFull: true,
  answersBy: 'female',
}

const KEPT = 'lx-preferences'

/** A setting kept in the browser's storage under its own key, read, written and watched. */
export interface Kept<T> {
  /** The value as it stands; read once from the store, then held. */
  readonly read: () => T
  /** Keeps `value` and tells the watchers; a window that may not write keeps it in memory. */
  readonly write: (value: T) => void
  /** Calls `listener` at each change, made here or in another window, until the returned call. */
  readonly watch: (listener: () => void) => () => void
}

/** Each kept setting's way to read its key again, by the key, for a change from another window. */
const owned = new Map<string, () => void>()

const stored = (key: string): string | null => {
  try {
    return globalThis.localStorage?.getItem(key) ?? null
  } catch {
    return null
  }
}

/**
 * The setting kept under `key`: `decode` reads what is stored (null when nothing is) and answers
 * the default for what it cannot read; `encode` writes it. A key is owned once.
 */
export function keptSetting<T>(
  key: string,
  decode: (raw: string | null) => T,
  encode: (value: T) => string,
): Kept<T> {
  const watchers = new Set<() => void>()
  let held: { readonly value: T } | null = null
  const tell = () => {
    for (const watcher of watchers) watcher()
  }
  owned.set(key, () => {
    held = null
    tell()
  })
  return {
    read: () => (held ??= { value: decode(stored(key)) }).value,
    write: (value) => {
      held = { value }
      try {
        globalThis.localStorage?.setItem(key, encode(value))
      } catch {
        /* An ephemeral window keeps the choice while it is open. */
      }
      tell()
    },
    watch: (listener) => {
      watchers.add(listener)
      return () => void watchers.delete(listener)
    },
  }
}

const known = <T extends string>(value: unknown, of: readonly T[], fallback: T): T =>
  of.find((one) => one === value) ?? fallback

function objectOf(raw: string | null): Readonly<Record<string, unknown>> {
  try {
    const kept: unknown = JSON.parse(raw ?? '{}')
    return typeof kept === 'object' && kept !== null ? { ...kept } : {}
  } catch {
    return {}
  }
}

/** The small window's switch. Until 0.24 it was off until chosen, and its "off" was kept whoever had chosen it: that says
 *  nothing by itself. */
function smallWindowIn(kept: Readonly<Record<string, unknown>>): boolean | null {
  const chosen = kept['smallWindow']
  if (typeof chosen === 'boolean') return chosen
  return kept['small'] === true ? true : null
}

/** The preferences kept as one JSON object; what is missing or unknown takes its default. */
function decodePreferences(raw: string | null): Preferences {
  const kept = objectOf(raw)
  return {
    theme: known(kept['theme'], THEMES, DEFAULTS.theme),
    uiFont: known(kept['uiFont'], Object.keys(UI_FONTS) as UiFont[], DEFAULTS.uiFont),
    codeFont: known(kept['codeFont'], Object.keys(CODE_FONTS) as CodeFont[], DEFAULTS.codeFont),
    ligatures: typeof kept['ligatures'] === 'boolean' ? kept['ligatures'] : DEFAULTS.ligatures,
    optionMeta: known(kept['optionMeta'], OPTION_METAS, DEFAULTS.optionMeta),
    glass: known(kept['glass'], GLASS_LEVELS, DEFAULTS.glass),
    textSize: known(kept['textSize'], TEXT_SIZES, DEFAULTS.textSize),
    haptics: typeof kept['haptics'] === 'boolean' ? kept['haptics'] : DEFAULTS.haptics,
    agentAccess:
      typeof kept['agentAccess'] === 'boolean' ? kept['agentAccess'] : DEFAULTS.agentAccess,
    agentChrome:
      typeof kept['agentChrome'] === 'boolean' ? kept['agentChrome'] : DEFAULTS.agentChrome,
    smallWindow: smallWindowIn(kept),
    smallCorner: (kept['smallCorner'] ?? kept['wingCorner']) !== false,
    smallEdge: known(kept['smallEdge'], SHELF_PLACES, DEFAULTS.smallEdge),
    smallFull: (kept['smallFull'] ?? kept['wingFull']) !== false,
    answersBy: known(kept['answersBy'], VOICE_SPEAKERS, DEFAULTS.answersBy),
  }
}

const store = keptSetting(KEPT, decodePreferences, JSON.stringify)
store.watch(() => applyPreferences(store.read()))
store.read()

/**
 * Whether the person's Appearance is dark or light; undefined under System, which leaves it to the
 * system's.
 */
export function chosenDark(prefs: Preferences): boolean | undefined {
  return prefs.theme === 'system' ? undefined : prefs.theme === 'dark'
}

/** Puts the preferences on the page: its Appearance (`data-appearance`, whose rule in the page's
 *  sheet sets the colour scheme, so a build that stands in for `light-dark` with the system's media
 *  query follows it too), the two fonts, the ligatures, and the glass's level (`data-level`,
 *  which the page's coat takes where the window is glass). */
export function applyPreferences(prefs: Preferences = store.read()): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.dataset['appearance'] = prefs.theme
  root.style.setProperty('--lx-font', UI_FONTS[prefs.uiFont].stack)
  root.style.setProperty('--lx-mono', CODE_FONTS[prefs.codeFont].stack)
  root.dataset['ligatures'] = prefs.ligatures ? 'on' : 'off'
  root.dataset['level'] = prefs.glass
  root.dataset['text'] = prefs.textSize
}

export function setPreference<K extends keyof Preferences>(key: K, value: Preferences[K]): void {
  if (store.read()[key] === value) return
  store.write({ ...store.read(), [key]: value })
}

/**
 * Takes a change made in another window of the same app: the windows share one store (the
 * browser's local storage), and the page tells each of the others (`storage`) when one writes it.
 * Each window then reads the setting of that key again (every one when the store was cleared),
 * puts the preferences on its page and tells the watchers. Called once at a page's start; a second
 * call for the same page changes nothing.
 */
const following = new WeakSet<object>()
export function followOtherWindows(page: EventTarget = globalThis.window): void {
  if (following.has(page)) return
  following.add(page)
  page.addEventListener('storage', (event) => {
    const key = (event as { key?: string | null }).key
    if (key === undefined || key === null) for (const again of owned.values()) again()
    else owned.get(key)?.()
  })
}

/** Calls `listener` at each change of the preferences, until the returned call. */
export const watchPreferences = (listener: () => void): (() => void) => store.watch(listener)

/** The preferences as they stand, for code that reads them on an event (a key pressed). */
export const preferences = (): Preferences => store.read()

export function usePreferences(): Preferences {
  return useSyncExternalStore(watchPreferences, store.read)
}
