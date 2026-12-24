/**
 * The plugin's own settings, in the vault's `data.json`: where localixd is. Everything about the chat itself (agents, models, the open note as context) is kept
 * by localixd for every client and is changed in the chat's own Settings.
 */
import { fields, string } from '@localix-code/contracts'

export interface OwnSettings {
  /** The localixd to run; empty: looked for. */
  readonly daemonPath: string
}

const path = fields({ daemonPath: string })

/** What was kept, when it reads as itself, else the default. */
export const readSettings = (kept: unknown): OwnSettings => ({
  daemonPath: path(kept)?.daemonPath ?? '',
})
