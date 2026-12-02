/**
 * What the editor's own context menu needs to know about an element of the page: the host
 * contributes menus for the webview, and the editor shows the one for the section under the
 * pointer, from the element's `data-vscode-context` (JSON; the innermost element wins and its
 * parents' keys merge in, so a file link inside a message names its own section). The browser's
 * own items (Cut, Copy, Paste) are left out. Pure.
 */
import type { Lines } from '@localix-code/contracts'

const NO_DEFAULTS = { preventDefaultContextMenuItems: true } as const

/**
 * A file or folder: its menu opens, reveals, copies the path, adds it to the chat. `attached`:
 * it is already in the message being written, so the menu does not offer to add it again.
 */
export function fileContext(
  path: string,
  lines: Lines | null,
  folder: boolean,
  attached = false,
): string {
  const range = lines ? { line: lines.start, endLine: lines.end } : {}
  const mark = attached ? { attached } : {}
  return JSON.stringify({ webviewSection: 'file', path, ...range, folder, ...mark, ...NO_DEFAULTS })
}

/** A message, the agent's or the person's: its menu copies its text. */
export function messageContext(text: string): string {
  return JSON.stringify({ webviewSection: 'message', text, ...NO_DEFAULTS })
}

/** A code block: its menu copies or inserts its code. */
export function codeContext(text: string, language: string | null): string {
  const named = language ? { language } : {}
  return JSON.stringify({ webviewSection: 'code', text, ...named, ...NO_DEFAULTS })
}
