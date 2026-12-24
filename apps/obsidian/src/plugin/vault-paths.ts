/**
 * A vault's paths and the computer's: Obsidian names a file by its path in the vault, an agent and
 * localixd by its whole path. Pure over the vault's folder.
 */
import { realpathSync } from 'node:fs'

import type { App } from 'obsidian'
import { FileSystemAdapter } from 'obsidian'

/** The vault's folder on disk, by its real path, as localixd names it: a vault may be reached
 *  through a link. The plugin is for the desktop, whose vaults are all folders. */
export function vaultFolder(app: App): string {
  const { adapter } = app.vault
  if (!(adapter instanceof FileSystemAdapter)) throw new Error('this vault is not a folder on disk')
  return realpathSync(adapter.getBasePath())
}

export const wholePath = (vault: string, path: string): string =>
  path === '' || path === '/' ? vault : `${vault}/${path}`

/** `path`'s place in the vault; null outside it. The vault itself is ''. */
export function insidePath(vault: string, path: string): string | null {
  if (path === vault) return ''
  return path.startsWith(`${vault}/`) ? path.slice(vault.length + 1).replace(/\/+$/, '') : null
}
