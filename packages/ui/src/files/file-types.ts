/** A path's extension, lower case and without the dot; none for a dotfile or a bare name. */
export function extensionOf(path: string): string {
  const name = (path.split('/').pop() ?? '').toLowerCase()
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1) : ''
}
