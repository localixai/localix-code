/**
 * What the editor says of itself to the pages beside its answers (`HostOwn`): its commands' keys,
 * read from what the extension contributes (`contributes.keybindings` in its manifest, the one
 * place they are written), and the hint for a drag the page cannot take, since the editor's frame
 * passes files to a webview only while Shift is held.
 */
import type { KeyBinding } from '@localix-code/contracts'
import { fields, orNull, string } from '@localix-code/contracts'
import type { HostOwn } from '@localix-code/runtime'

import { contributed } from './manifest-parts.ts'

const DROP_HINT = 'Hold Shift while dragging files from VS Code'

const keybinding = fields({ command: string, key: string, mac: orNull(string) })

/** The commands' keys as a manifest contributes them; an entry missing a key is left out. */
export function contributedBindings(manifest: unknown): Readonly<Record<string, KeyBinding>> {
  const own = contributed(manifest, 'keybindings').flatMap((entry) => keybinding(entry) ?? [])
  return Object.fromEntries(own.map(({ command, key, mac }) => [command, { key, mac: mac ?? key }]))
}

/** The editor's own words for the pages, from the extension's manifest. */
export function editorOwn(manifest: unknown): HostOwn {
  return { bindings: contributedBindings(manifest), dropHint: DROP_HINT }
}
