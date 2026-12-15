/**
 * What a drag inside the ui carries, written to its `DataTransfer` and read back by one reader:
 * a machine's files and folders (the project's absolute folder, each entry's path in it and
 * whether it is a folder), a document's tab, a session, or a card of the board (a task). Each kind has a type of its own, so a
 * place can tell what is coming while the drag is still over it (a browser shows only the types
 * until the drop). Beside it go `text/plain` (the absolute paths, one a line; a session's title;
 * nothing for a tab)
 * and, for files, `text/uri-list`, so a drop into another program reads too. The drag under way
 * is also held here (`current`), so a place can judge the items themselves before the drop.
 */

/** A file or folder of the project on the machine. */
export interface DragEntry {
  /** The project's folder, absolute. */
  readonly root: string
  /** Its path in the project, `/`-separated, never empty. */
  readonly path: string
  readonly folder: boolean
}

export type DragPayload =
  | { readonly entries: readonly DragEntry[] }
  /** A document's tab, by its key in the pane; `from` and `carry` where it may go to another window. */
  | { readonly tab: DragTab }
  | { readonly session: { readonly id: string; readonly title: string } }
  /** A card of the board: localixd's task, by its id. */
  | { readonly task: { readonly id: string; readonly title: string } }

/**
 * A tab as it drags. Where the page has other windows it also carries the page it left (`from`)
 * and its document with its work session (`carry`, `workspace/tab-carry.ts`), so another window's
 * row can take it.
 */
export interface DragTab {
  readonly key: string
  readonly label: string
  readonly path: string | null
  readonly from?: string
  readonly carry?: string
}

/** The type of each kind on the `DataTransfer` (lower case, as browsers report them). */
export const DRAG_TYPES = {
  entries: 'application/vnd.localix.entries+json',
  tab: 'application/vnd.localix.tab+json',
  session: 'application/vnd.localix.session+json',
  task: 'application/vnd.localix.task+json',
} as const
type Kind = keyof typeof DRAG_TYPES

/** The part of a `DataTransfer` written to. */
export interface DragSink {
  readonly setData: (type: string, text: string) => void
}

/** The part of a `DataTransfer` read from. */
export interface DragSource {
  readonly types: readonly string[]
  readonly getData: (type: string) => string
}

/** An entry's absolute path on the machine. */
export const absolute = (entry: DragEntry): string =>
  `${entry.root.replace(/[\\/]+$/, '')}/${entry.path}`

const fileUri = (path: string): string =>
  `file://${path.split('/').map(encodeURIComponent).join('/')}`

const kindOf = (payload: DragPayload): Kind => {
  if ('entries' in payload) return 'entries'
  if ('tab' in payload) return 'tab'
  return 'session' in payload ? 'session' : 'task'
}

/** What each kind writes besides its own type. */
const PLAIN: { readonly [K in Kind]: (payload: DragPayload) => Record<string, string> } = {
  entries: (payload) => {
    const paths = 'entries' in payload ? payload.entries.map(absolute) : []
    return {
      'text/plain': paths.join('\n'),
      'text/uri-list': paths.map(fileUri).join('\r\n'),
    }
  },
  // A tab carries nothing another program takes: let go outside the window, it is torn out into a
  // window of its own (`workspace/tear-out.ts`), never dropped into the Finder as a clipping.
  tab: () => ({}),
  session: (payload) => ({ 'text/plain': 'session' in payload ? payload.session.title : '' }),
  task: (payload) => ({ 'text/plain': 'task' in payload ? payload.task.title : '' }),
}

let current: DragPayload | null = null

/** Writes `payload` to a drag starting now, and holds it as the drag under way. */
export function writeDrag(sink: DragSink, payload: DragPayload): void {
  const kind = kindOf(payload)
  sink.setData(DRAG_TYPES[kind], JSON.stringify(payload))
  for (const [type, text] of Object.entries(PLAIN[kind](payload))) sink.setData(type, text)
  current = payload
}

/** The drag under way started in this page, until it ends. */
export const dragUnderWay = (): DragPayload | null => current

/** The drag ended (dropped, cancelled with Escape, or let go outside). */
export function dragEnded(): void {
  current = null
}

/** Which of our kinds a drag carries, from its types alone (all a place sees while over). */
export function dragKind(types: readonly string[]): Kind | null {
  const lower = types.map((type) => type.toLowerCase())
  const found = (Object.keys(DRAG_TYPES) as Kind[]).find((kind) => lower.includes(DRAG_TYPES[kind]))
  return found ?? null
}

const text = (value: unknown): value is string => typeof value === 'string'

function entryOf(value: unknown): DragEntry | null {
  if (typeof value !== 'object' || value === null) return null
  const { root, path, folder } = value as Record<string, unknown>
  return text(root) && text(path) && path !== '' && typeof folder === 'boolean'
    ? { root, path, folder }
    : null
}

/** Each kind's check of what came back from JSON. */
const CHECK: { readonly [K in Kind]: (value: Record<string, unknown>) => DragPayload | null } = {
  entries: ({ entries }) => {
    if (!Array.isArray(entries)) return null
    const read = entries.map(entryOf)
    return read.length > 0 && read.every((e) => e !== null) ? { entries: read } : null
  },
  tab: ({ tab }) => {
    const t = (tab ?? {}) as Record<string, unknown>
    if (!text(t['key']) || !text(t['label']) || !(t['path'] === null || text(t['path'])))
      return null
    const { from, carry } = t
    return {
      tab: {
        key: t['key'],
        label: t['label'],
        path: t['path'],
        ...(text(from) && text(carry) ? { from, carry } : {}),
      },
    }
  },
  session: ({ session }) => {
    const s = (session ?? {}) as Record<string, unknown>
    return text(s['id']) && text(s['title'])
      ? { session: { id: s['id'], title: s['title'] } }
      : null
  },
  task: ({ task }) => {
    const t = (task ?? {}) as Record<string, unknown>
    return text(t['id']) && text(t['title']) ? { task: { id: t['id'], title: t['title'] } } : null
  },
}

/** The payload a drop carries, or null when it carries none of ours (or one that does not read). */
export function readDrag(source: DragSource): DragPayload | null {
  const kind = dragKind(source.types)
  if (kind === null) return null
  try {
    const value = JSON.parse(source.getData(DRAG_TYPES[kind])) as unknown
    return typeof value === 'object' && value !== null
      ? CHECK[kind](value as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}
