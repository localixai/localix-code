/**
 * Where the phone's chat finds localixd: the loopback port of a daemon running on this phone, the
 * token that names its device, and the folder new chats start in (a path inside the daemon's own
 * system, which it checks is real). Kept in the WebView's own storage, which only this app reads;
 * nothing of it is in the build. A setting is parsed here once, so the rest of the app takes only a
 * complete, valid one.
 */

/** A daemon's loopback port, its device token and the folder new chats start in. */
export interface Settings {
  readonly port: number
  readonly token: string
  readonly folder: string
}

/** What the person typed, before it is checked. */
export interface Typed {
  readonly port: string
  readonly token: string
  readonly folder: string
}

/** The place the settings are kept: the WebView's `localStorage`, or a fake in a test. */
export interface Shelf {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

const KEY = 'localix.mobile.daemon'

/** The port `daemon.toml`'s documentation names, offered until the person types their own. */
const DEFAULT_PORT = '7787'

/** The folder offered at first: the home of the system the daemon runs in. */
const DEFAULT_FOLDER = '/root'

/** The settings, or the sentence that says what is wrong with what was typed. */
export type Parsed =
  | { readonly ok: true; readonly settings: Settings }
  | { readonly ok: false; readonly problem: string }

export function parseSettings(typed: Typed): Parsed {
  const port = Number(typed.port.trim())
  if (!Number.isInteger(port) || port < 1 || port > 65_535)
    return { ok: false, problem: 'The port is a whole number from 1 to 65535.' }
  const token = typed.token.trim()
  if (token === '')
    return { ok: false, problem: 'Paste the token localixd printed for this phone.' }
  if (/\s/.test(token)) return { ok: false, problem: 'A token has no spaces.' }
  const folder = typed.folder.trim()
  if (!folder.startsWith('/')) return { ok: false, problem: 'The folder is a full path, from /.' }
  return { ok: true, settings: { port, token, folder } }
}

/** The kept settings, or null when none were kept or what was kept no longer reads as settings. */
export function readSettings(shelf: Shelf): Settings | null {
  const raw = shelf.getItem(KEY)
  if (raw === null) return null
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }
  if (typeof value !== 'object' || value === null) return null
  const { port, token, folder } = value as Record<string, unknown>
  if (typeof port !== 'number' || typeof token !== 'string' || typeof folder !== 'string')
    return null
  const parsed = parseSettings({ port: String(port), token, folder })
  return parsed.ok ? parsed.settings : null
}

/** The settings as the form shows them again; the defaults when none were kept. */
export function typedOf(settings: Settings | null): Typed {
  if (settings === null) return { port: DEFAULT_PORT, token: '', folder: DEFAULT_FOLDER }
  return { port: String(settings.port), token: settings.token, folder: settings.folder }
}
