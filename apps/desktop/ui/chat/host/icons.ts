//! The window's file pictures as the shared chat's icon theme. The window tells the page its one
//! table (`browser::file_table`: each picture's whole SVG, and how a file's whole name or extension
//! names one), the same the side's tree draws with; the chat looks a path up in it as it does in
//! an editor's theme. Each drawing becomes an image by a data URL, which the page's policy allows,
//! so no picture runs as script. How a name begins (`starts`) has no place in the theme and is left
//! out: such a file takes its extension's picture.
import type { FileIconDef, FileIconTheme } from '@localix-code/contracts'

type Table = Readonly<Record<string, unknown>>

const table = (value: unknown): Table =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Table) : {}

/** The string values of an object, by their keys. */
function texts(value: unknown): Record<string, string> {
  return Object.fromEntries(
    Object.entries(table(value)).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  )
}

/** The picture `key` names when the table has its drawing; null otherwise. */
function known(icons: Readonly<Record<string, FileIconDef>>, key: unknown): string | null {
  return typeof key === 'string' && key in icons ? key : null
}

/** The theme of the window's table; null when it has no drawings. */
export function iconTheme(data: unknown): FileIconTheme | null {
  const said = table(data)
  const icons: Record<string, FileIconDef> = Object.fromEntries(
    Object.entries(texts(said.svgs)).map(([key, svg]) => [
      key,
      { kind: 'image', src: `data:image/svg+xml,${encodeURIComponent(svg)}` } satisfies FileIconDef,
    ]),
  )
  if (Object.keys(icons).length === 0) return null
  const drawn = (lookup: Record<string, string>) =>
    Object.fromEntries(Object.entries(lookup).filter(([, key]) => key in icons))
  return {
    fonts: [],
    icons,
    file: known(icons, said.file),
    folder: known(icons, said.folder),
    folderOpen: known(icons, said.folderOpen),
    names: drawn(texts(said.names)),
    extensions: drawn(texts(said.exts)),
    languages: {},
    folderNames: {},
  }
}
