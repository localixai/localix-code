/**
 * What the app's shell says it has (`apps/web/src-tauri`, `src/platform/*.rs`): its list of
 * capabilities, put on the page before it runs (`LocalixShell`). Whether the page is in the
 * shell at all is Tauri's own mark. A capability not in the list is not there; the two lists are
 * held to each other by `tests/shell-capabilities.test.ts`.
 */

export const SHELL_CAPABILITIES = [
  'haptics',
  'clipboard',
  'window-feel',
  'links',
  'back-key',
  'ground',
  'window-look',
  'this-machine',
  'phone',
  'keeper',
  'menu-bar',
  'computer-files',
  'returns',
  'kept',
  'notices',
  'shared',
  'recents',
  'anywhere-key',
  'small',
  'microphone',
  'on-disk',
  'updates',
  'windows',
  'pages',
  'page-hands',
  'page-cut',
  'loopback',
  'downloads',
  'servers',
] as const
export type ShellCapability = (typeof SHELL_CAPABILITIES)[number]

/** Whether the page runs inside the app's shell. */
export const inShell = (): boolean =>
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

/** The capabilities `said` names that the page knows, each once. */
export function capabilitiesOf(said: unknown): ReadonlySet<ShellCapability> {
  const listed = Array.isArray(said) ? said : []
  return new Set(SHELL_CAPABILITIES.filter((known) => listed.includes(known)))
}

/** The capabilities the shell put on the page; none outside it. */
export function shellCapabilities(): ReadonlySet<ShellCapability> {
  const shell = (globalThis as { LocalixShell?: { capabilities?: unknown } }).LocalixShell
  return capabilitiesOf(shell?.capabilities)
}
