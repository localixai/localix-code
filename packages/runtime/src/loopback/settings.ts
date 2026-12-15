/**
 * What a page host keeps to reach localixd on a loopback port (the phone, the browser): the port,
 * the token that names this device to the daemon, and the folder new chats start in (a path on
 * the daemon's machine, which it checks is real). What the person typed is parsed here once, so
 * the rest of a host takes only a complete, valid setting; where it is kept is the host's.
 */

/** A daemon's loopback port, this device's token and the folder new chats start in. */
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

/** The settings, or the sentence that says what is wrong with what was typed and the field it
 *  is about, so a form clears it as that field is typed into again. */
export type Parsed =
  | { readonly ok: true; readonly settings: Settings }
  | { readonly ok: false; readonly problem: string; readonly field: keyof Typed }

export function parseSettings(typed: Typed): Parsed {
  const port = Number(typed.port.trim())
  if (!Number.isInteger(port) || port < 1 || port > 65_535)
    return { ok: false, field: 'port', problem: 'The port is a whole number from 1 to 65535.' }
  const token = typed.token.trim()
  if (token === '')
    return {
      ok: false,
      field: 'token',
      problem: 'Paste the token localixd printed for this device.',
    }
  if (/\s/.test(token)) return { ok: false, field: 'token', problem: 'A token has no spaces.' }
  const folder = typed.folder.trim()
  if (!folder.startsWith('/'))
    return { ok: false, field: 'folder', problem: 'The folder is a full path, from /.' }
  return { ok: true, settings: { port, token, folder } }
}

/** Kept settings read back: null when what was kept no longer reads as complete settings. */
export function keptSettings(value: unknown): Settings | null {
  if (typeof value !== 'object' || value === null) return null
  const { port, token, folder } = value as Record<string, unknown>
  if (typeof port !== 'number' || typeof token !== 'string' || typeof folder !== 'string')
    return null
  const parsed = parseSettings({ port: String(port), token, folder })
  return parsed.ok ? parsed.settings : null
}
