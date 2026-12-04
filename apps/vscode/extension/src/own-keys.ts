/**
 * What the editor says of itself to the pages beside its answers (`HostOwn`): its commands' keys,
 * read from what the extension contributes (`contributes.keybindings` in its manifest, the one
 * place they are written), and the hint for a drag the page cannot take, since the editor's frame
 * passes files to a webview only while Shift is held.
 */
import type { KeyBinding } from '@localix-code/contracts'
import type { HostOwn } from '@localix-code/runtime'

const DROP_HINT = 'Hold Shift while dragging files from VS Code'

const isText = (value: unknown): value is string => typeof value === 'string'

/** The commands' keys as a manifest contributes them; an entry missing a key is left out. */
export function contributedBindings(manifest: unknown): Readonly<Record<string, KeyBinding>> {
  const contributes = (manifest as { readonly contributes?: unknown } | null)?.contributes
  const list = (contributes as { readonly keybindings?: unknown } | undefined)?.keybindings
  if (!Array.isArray(list)) return {}
  const entries = list.flatMap((entry: unknown) => {
    const { command, key, mac } = (entry ?? {}) as Record<string, unknown>
    return isText(command) && isText(key) ? [[command, { key, mac: isText(mac) ? mac : key }]] : []
  })
  return Object.fromEntries(entries) as Record<string, KeyBinding>
}

/** The editor's own words for the pages, from the extension's manifest. */
export function editorOwn(manifest: unknown): HostOwn {
  return { bindings: contributedBindings(manifest), dropHint: DROP_HINT }
}
