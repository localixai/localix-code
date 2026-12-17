/**
 * The page's first frame in the person's own Appearance, before the app's script is read: a
 * person who chose Dark or Light (Settings, kept as `lx-preferences`) has it on the page's root
 * at once, so the ground drawn while the page loads (index.html) is theirs, never a flash of the
 * system's; the glass's level too, for a glass window's coat. A plain script by its own file:
 * the shell's content policy takes no inline one.
 */
try {
  const kept = JSON.parse(localStorage.getItem('lx-preferences') ?? 'null')
  const theme = kept === null ? null : kept.theme
  if (theme === 'dark' || theme === 'light') {
    document.documentElement.dataset.appearance = theme
    const narrow =
      typeof matchMedia === 'function' &&
      matchMedia('(max-width: 39.99rem), (pointer: coarse) and (max-width: 63.99rem)').matches
    const color = theme === 'light' ? '#f7f7f7' : narrow ? '#000000' : '#070707'
    const meta = document.createElement('meta')
    meta.name = 'theme-color'
    meta.dataset.dynamic = '1'
    meta.content = color
    document.head.append(meta)
  }
  // The glass's level, so a glass window's first frame has the person's coat (index.html).
  const level = kept === null ? null : kept.glass
  if (level === 'low' || level === 'standard' || level === 'high' || level === 'off')
    document.documentElement.dataset.level = level
} catch {
  // A store that cannot be read: the system's scheme stands.
}
