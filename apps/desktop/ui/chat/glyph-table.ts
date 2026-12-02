//! Which of the host's file pictures (`icons`, from `file_icons.rs`) an entry takes, pure, as the
//! host's own lookup does: a folder the folder's; a file by its whole name in lower case, then by
//! the longest of the starts the host lists that it begins with (`tsconfig.`), then by its
//! longest extension (`d.ts` before `ts`), then the plain file's. A name that is all extension
//! (`.zshrc`) has none.

/** The host's table of file pictures (`file_icons.rs` `table`): the plain file's and the folder's
 *  keys, the keys by whole name, by start of name and by extension, and each key's SVG. */
export interface GlyphTable {
  readonly file?: string
  readonly folder?: string
  readonly folderOpen?: string
  readonly names?: Readonly<Record<string, string>>
  readonly starts?: Readonly<Record<string, string>>
  readonly exts?: Readonly<Record<string, string>>
  readonly svgs?: Readonly<Record<string, string>>
}

/** The key of the picture for `name` in `table`, or null when the host sent no table. */
export function glyphKey(table: GlyphTable | null | undefined, name: string | null | undefined, folder = false): string | null {
  if (!table) return null
  if (folder) return table.folder || null
  const lower = String(name || '').toLowerCase()
  const whole = table.names?.[lower]
  if (whole) return whole
  // The longest start the name begins with (`.eslintrc.json` is `.eslintrc`'s, not `.e`'s).
  const starts = table.starts || {}
  const start = Object.keys(starts).filter((begin) => lower.startsWith(begin))
    .sort((a, b) => b.length - a.length)[0]
  if (start) return starts[start] ?? null
  const dots = lower.split('.')
  // The first name before a dot is the stem; an empty stem (`.zshrc`) leaves no extension.
  for (let at = dots[0] ? 1 : 2; at < dots.length; at++) {
    const key = table.exts?.[dots.slice(at).join('.')]
    if (key) return key
  }
  return table.file || null
}
