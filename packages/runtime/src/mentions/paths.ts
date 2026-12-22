/**
 * A path's name and its folder, as the `@` rows word them, with no platform module: the pages'
 * hosts run in a browser as well as in Node. Either separator counts, so a Windows path reads as
 * a POSIX one does.
 */

const lastSeparator = (path: string): number =>
  Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))

/** `path` without its closing separators; a root keeps its own. */
export const trimmed = (path: string): string =>
  path.length > 1 ? path.replace(/[\\/]+$/, '') : path

/** The last part of `path`: `a.ts` of `/w/src/a.ts`. */
export function basename(path: string): string {
  const whole = trimmed(path)
  return whole.slice(lastSeparator(whole) + 1)
}

/** The folder holding `path`: `/w/src` of `/w/src/a.ts`, `.` of a bare name, `/` of `/a`. */
export function dirname(path: string): string {
  const whole = trimmed(path)
  const at = lastSeparator(whole)
  if (at < 0) return '.'
  if (at === 0) return whole.slice(0, 1)
  return whole.slice(0, at)
}
