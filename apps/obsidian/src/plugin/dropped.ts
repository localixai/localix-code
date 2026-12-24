/**
 * Notes dragged from Obsidian onto the chat: it drags them as its own links
 * (`obsidian://open?vault=…&file=…`), one a line, each a file's or a folder's path in the vault,
 * a note's without its `.md`. Pure; the plugin finds the files.
 */

/** The paths a dropped text names, as Obsidian writes them. */
export function droppedPaths(text: string): readonly string[] {
  return text.split(/\r?\n/).flatMap((line) => {
    if (!line.startsWith('obsidian://')) return []
    try {
      const path = new URL(line.trim()).searchParams.get('file')
      return path === null || path === '' ? [] : [path]
    } catch {
      // Not an address: another program's text, which names no note.
      return []
    }
  })
}
