/**
 * The phone's own settings, kept on the phone: the colour mode (light, dark, or the system's),
 * the text's size, its font, and whether the app answers the hand (haptics). Applied to the
 * page's root as `data-theme`, `data-text` and `data-font` (`phone.css` holds what each means)
 * and told to the window, so the bars around the page take its colours (`MainActivity`).
 */
const THEMES = ['light', 'dark', 'system'] as const
export type Theme = (typeof THEMES)[number]
const TEXT_SIZES = ['small', 'default', 'large'] as const
export type TextSize = (typeof TEXT_SIZES)[number]
const FONTS = ['system', 'inter', 'dm-sans'] as const
export type Font = (typeof FONTS)[number]

export interface Prefs {
  readonly theme: Theme
  readonly text: TextSize
  readonly font: Font
  readonly haptics: boolean
}

export const DEFAULT_PREFS: Prefs = {
  theme: 'dark',
  text: 'default',
  font: 'system',
  haptics: true,
}

const KEY = 'localix.mobile.prefs'

const oneOf = <T extends string>(values: readonly T[], value: unknown, fallback: T): T =>
  values.find((known) => known === value) ?? fallback

/** The settings a stored text holds, each unknown or missing one at its default. */
export function parsePrefs(text: string | null): Prefs {
  let raw: Record<string, unknown> = {}
  try {
    const value: unknown = text === null ? null : JSON.parse(text)
    if (typeof value === 'object' && value !== null) raw = value as Record<string, unknown>
  } catch {
    raw = {}
  }
  return {
    theme: oneOf(THEMES, raw['theme'], DEFAULT_PREFS.theme),
    text: oneOf(TEXT_SIZES, raw['text'], DEFAULT_PREFS.text),
    font: oneOf(FONTS, raw['font'], DEFAULT_PREFS.font),
    haptics: typeof raw['haptics'] === 'boolean' ? raw['haptics'] : DEFAULT_PREFS.haptics,
  }
}

/** Light or dark, the system's own for `system`. */
export function shownTheme(theme: Theme, systemDark: boolean): 'light' | 'dark' {
  if (theme === 'system') return systemDark ? 'dark' : 'light'
  return theme
}

// Read on first use: the module loads where there is no page too (its tests).
let kept: Prefs | null = null
const load = (): Prefs => (kept ??= parsePrefs(localStorage.getItem(KEY)))
const listeners = new Set<() => void>()
const systemDark = (): MediaQueryList => window.matchMedia('(prefers-color-scheme: dark)')

/** The window's hook for its bars (`MainActivity`), there in the app alone. */
interface WindowBridge {
  readonly setLight: (light: boolean) => void
}

function apply(): void {
  const root = document.documentElement
  const current = load()
  const shown = shownTheme(current.theme, systemDark().matches)
  root.dataset['theme'] = shown
  root.dataset['text'] = current.text
  root.dataset['font'] = current.font
  const bridge = (window as unknown as { LocalixWindow?: WindowBridge }).LocalixWindow
  bridge?.setLight(shown === 'light')
}

export const prefs = {
  get: load,
  set: (change: Partial<Prefs>): void => {
    kept = { ...load(), ...change }
    localStorage.setItem(KEY, JSON.stringify(kept))
    apply()
    for (const listener of listeners) listener()
  },
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}

/** Applies the settings now and again as the system's colour mode changes. */
export function watchPrefs(): void {
  apply()
  systemDark().addEventListener('change', apply)
}
