/**
 * What makes the editor's word of a file current, with no editor: its text is the disk's, and its
 * language servers have looked at it since it last changed. A server looks at a change a while
 * after it was made, and says what it found as it finds it; one with nothing new to say may say
 * nothing. So its problems are taken as current once it has spoken since the last change and is
 * quiet again, or once it had long enough to.
 */

/** Text as both sides hold it: with no mark of its order, its lines ended one way. */
const plainText = (text: string): string => text.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n')

/** Whether the editor's text is the disk's. One in another encoding than UTF-8 cannot be told, and
 *  is taken to be. */
export function sameText(editor: string, disk: Uint8Array): boolean {
  const read = new TextDecoder().decode(disk)
  return read.includes('\uFFFD') || plainText(read) === plainText(editor)
}

/** The least a change is given: servers hold back that long before they look at one. */
const LEAST_MS = 1200
/** How long its words have ended for it to be done. */
const QUIET_MS = 300
/** The longest one that says nothing is waited for. */
const MOST_MS = 3000

/** When the last change was made, and when a server last spoke, by one clock. */
export interface Heard {
  readonly changed: number
  readonly spoke: number
}

/** How much longer to wait at `now`: 0 once the problems are current. With `asked` the server that
 *  may say nothing was asked outright, and only what speaks beside it (a linter) is waited for. */
export function waitLeft({ changed, spoke }: Heard, now: number, asked = false): number {
  const silent = changed + (asked ? LEAST_MS : MOST_MS)
  const due = spoke > changed ? Math.max(changed + LEAST_MS, spoke + QUIET_MS) : silent
  return Math.max(0, due - now)
}
