/**
 * Where the phone's chat finds localixd: the loopback port of a daemon running on this phone, the
 * token that names its device, and the folder new chats start in (a path inside the daemon's own
 * system, which it checks is real). Kept in the WebView's own storage, which only this app reads;
 * nothing of it is in the build. A setting is parsed here once, so the rest of the app takes only a
 * complete, valid one (the runtime's `parseSettings`, which every page host shares).
 */
import type { Settings, Typed } from '@localix-code/runtime'
import { keptSettings } from '@localix-code/runtime'

export type { Settings, Typed }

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
  return keptSettings(value)
}

/** The settings as the form shows them again; the defaults when none were kept. */
export function typedOf(settings: Settings | null): Typed {
  if (settings === null) return { port: DEFAULT_PORT, token: '', folder: DEFAULT_FOLDER }
  return { port: String(settings.port), token: settings.token, folder: settings.folder }
}
