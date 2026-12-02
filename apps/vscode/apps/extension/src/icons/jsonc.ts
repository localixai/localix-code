/**
 * JSON with comments, as icon theme files are written, parsed tolerantly and pure: line and
 * block comments and trailing commas are dropped outside strings, then the text is plain JSON.
 * Null for text that is still not JSON.
 */

/** The text without comments and trailing commas; strings are kept as they are. */
export function stripJsonc(text: string): string {
  let out = ''
  let index = 0
  while (index < text.length) {
    const char = text[index] ?? ''
    const next = text[index + 1] ?? ''
    if (char === '"') {
      const end = stringEnd(text, index)
      out += text.slice(index, end)
      index = end
    } else if (char === '/' && next === '/') {
      const end = text.indexOf('\n', index)
      index = end < 0 ? text.length : end
    } else if (char === '/' && next === '*') {
      const end = text.indexOf('*/', index + 2)
      index = end < 0 ? text.length : end + 2
    } else {
      out += char
      index += 1
    }
  }
  return out.replaceAll(/,(\s*[}\]])/g, '$1')
}

/** The index just after the string that starts at `start`. */
function stringEnd(text: string, start: number): number {
  let index = start + 1
  while (index < text.length) {
    const char = text[index]
    if (char === '\\') index += 2
    else if (char === '"') return index + 1
    else index += 1
  }
  return text.length
}

export function parseJsonc(text: string): unknown {
  try {
    return JSON.parse(stripJsonc(text.replace(/^﻿/, ''))) as unknown
  } catch {
    // Not JSON even without comments: the caller says the theme could not be read.
    return null
  }
}
