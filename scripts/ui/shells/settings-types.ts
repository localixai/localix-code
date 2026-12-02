//! What the window tells Settings' page (settings.rs, localixd_settings.rs, updates.rs): the
//! settings with their defaults and choices, the localixd section, and the update row.

/** A setting's value as Settings holds it: a choice's key, or the font size. */
export type Setting = string | number

/** The settings as the window tells them, each with its default (`size`: the font size's). */
export interface SettingsFrame {
  settings: Record<string, Setting | undefined> & { font_size?: number }
  defaults: Record<string, Setting | undefined> & { size?: number }
  ui_fonts?: readonly { id: string; name: string }[]
  code_fonts?: readonly { id: string; name: string }[]
  /** The smallest and the largest font size. */
  sizes: readonly [number, number]
  /** Whether the window has glass, whose transparency is a setting. */
  glass: boolean
}

/** An agent localixd can run here, as it says it. */
export interface DaemonAgent {
  id: string
  name: string
  says: string
  ok: boolean
}

/** Settings' localixd: the copy in use and where it is from, the one chosen, the agents. */
export interface Daemon {
  version?: string | null
  from?: string | null
  path?: string | null
  program?: string | null
  chosen?: string | null
  failed?: string | null
  agents?: readonly DaemonAgent[] | null
  agents_failed?: string | null
  reading?: boolean
}

/** The update row: what the app says of its updates, and the one act it offers. */
export interface UpdateRow {
  title?: string
  says?: string
  failed?: boolean
  localixd?: string
  localixd_failed?: boolean
  notes?: string
  button?: string
  act?: string
  busy?: boolean
  progress?: number | null
}

/** What Settings' page posts to the window. */
export type Post = (said: Record<string, unknown>) => void
