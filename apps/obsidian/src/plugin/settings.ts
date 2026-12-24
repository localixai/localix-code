/**
 * The plugin's own settings, in the vault's `data.json`: where localixd is and whether the plugin
 * installs it. Everything about the chat itself (agents, models, the open note as context) is kept
 * by localixd for every client and is changed in the chat's own Settings.
 */
import { boolean, fields, string } from '@localix-code/contracts'

export interface OwnSettings {
  /** The localixd to run; empty: looked for. */
  readonly daemonPath: string
  /** Install localixd and keep it current without asking. */
  readonly autoInstall: boolean
}

const DEFAULTS: OwnSettings = { daemonPath: '', autoInstall: true }

const path = fields({ daemonPath: string })
const install = fields({ autoInstall: boolean })

/** What was kept, each part that reads as itself, else its default. */
export const readSettings = (kept: unknown): OwnSettings => ({
  daemonPath: path(kept)?.daemonPath ?? DEFAULTS.daemonPath,
  autoInstall: install(kept)?.autoInstall ?? DEFAULTS.autoInstall,
})
