/**
 * Where the extension takes the person in the editor's Settings: a place of them, found by
 * the settings' ids, so the editor shows those settings alone and nothing to search for. The
 * app opens its own Settings at the same places (its `SettingsPlace`), and the two say the same.
 */

/** The daemon's own settings, where "Open Daemon Settings" goes: as the app's localixd section. */
export const DAEMON_SETTINGS: readonly string[] = ['localix.daemonPath', 'localix.autoInstall']

/** The Settings editor's query that shows the settings `ids` alone. */
export function settingsQuery(ids: readonly string[]): string {
  return `@id:${ids.join(',')}`
}
