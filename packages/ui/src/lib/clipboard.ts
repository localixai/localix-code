/**
 * The system clipboard's text, read for a paste the person asked for (a terminal's Paste key,
 * Ctrl+Shift+V). A page reads it itself where it may; an app whose page may not (a phone's
 * WebView refuses `navigator.clipboard.readText`) gives its own reader (`setClipboardReader`).
 * A read that is refused or fails says so: it is never taken for an empty clipboard.
 */

/** Why no text came. */
export class ClipboardRefused extends Error {}

let read: () => Promise<string> = async () => {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
    throw new ClipboardRefused('This window cannot read the clipboard.')
  }
  try {
    return await navigator.clipboard.readText()
  } catch {
    throw new ClipboardRefused('Allow this site to read the clipboard to paste here.')
  }
}

/** The clipboard's text now. */
export function readClipboard(): Promise<string> {
  return read()
}

/** Makes `next` the clipboard's reader: the app's own, where it has one. */
export function setClipboardReader(next: () => Promise<string>): void {
  read = async () => {
    try {
      return await next()
    } catch {
      throw new ClipboardRefused('The clipboard could not be read.')
    }
  }
}
