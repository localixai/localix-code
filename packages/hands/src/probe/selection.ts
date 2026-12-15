/**
 * What the person selected on the page, as a message's page chip carries it: the selection's
 * text, trimmed and cut to the handle's limit (`resolve-page.ts` in the runtime).
 */

/** The most of a selection that is read. */
const MOST = 2000

/** The page's selection now, '' with none. */
export function selection(): string {
  const text = (getSelection()?.toString() ?? '').trim()
  return text.length > MOST ? text.slice(0, MOST) : text
}
