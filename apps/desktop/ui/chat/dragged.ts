//! What a drop over the chat gives, pure: the paths of a `text/uri-list` (the side's tree gives a
//! folder's with a closing slash; the Finder may not), and whether a drag is one the chat takes
//! at all. Words dragged are the field's, as anywhere else.
import { nth } from '../shared/nth'

/** The absolute paths a `text/uri-list` names (`#` lines are remarks), a folder's slash kept. */
export function urisToPaths(text: string | null | undefined): string[] {
  const paths: string[] = []
  for (const line of String(text || '').split(/\r?\n/)) {
    const uri = line.trim()
    if (!uri || uri.startsWith('#') || !/^file:/i.test(uri)) continue
    try {
      const path = decodeURIComponent(nth(uri.replace(/^file:(\/\/[^/]*)?/i, '').split('#'), 0))
      if (path.startsWith('/')) paths.push(path)
    } catch { /* An address that does not decode names no path. */ }
  }
  return paths
}

/** Whether a drag carries what the chat takes: addresses or files. */
export const takesDrag = (types: Iterable<string> | null | undefined): boolean =>
  [...(types || [])].some((type) => type === 'text/uri-list' || type === 'Files')

/** The most a picture let go over the chat may weigh to go with a message. */
export const pictureBytes = 5 * 1024 * 1024

/** The pictures the page reads from a drop itself; the host gives every other file as a path
 *  (`dropped`), so one file never comes both ways. */
export const isPicture = (file: { readonly type?: string } | null | undefined): boolean =>
  /^image\/(png|jpeg|gif|webp)$/.test(file?.type || '')
