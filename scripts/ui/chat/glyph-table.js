//! Which of the host's file pictures (`icons`, from `file_icons.rs`) an entry takes, pure, as the
//! host's own lookup does: a folder the folder's; a file by its whole name in lower case, then by
//! the longest of the starts the host lists that it begins with (`tsconfig.`), then by its
//! longest extension (`d.ts` before `ts`), then the plain file's. A name that is all extension
//! (`.zshrc`) has none.

/** The key of the picture for `name` in `table`, or null when the host sent no table. */
export function glyphKey(table, name, folder = false) {
  if (!table) return null
  if (folder) return table.folder || null
  const lower = String(name || '').toLowerCase()
  const whole = table.names?.[lower]
  if (whole) return whole
  // The longest start the name begins with (`.eslintrc.json` is `.eslintrc`'s, not `.e`'s).
  const start = Object.keys(table.starts || {}).filter((begin) => lower.startsWith(begin))
    .sort((a, b) => b.length - a.length)[0]
  if (start) return table.starts[start]
  const dots = lower.split('.')
  // The first name before a dot is the stem; an empty stem (`.zshrc`) leaves no extension.
  for (let at = dots[0] ? 1 : 2; at < dots.length; at++) {
    const key = table.exts?.[dots.slice(at).join('.')]
    if (key) return key
  }
  return table.file || null
}
