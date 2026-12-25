/**
 * A chat's tabs as the `window` tool sees them (the runtime's `WindowDocs`, which this matches in
 * shape): the files and terminals of its work session, under their documents' keys (`f:<path>`,
 * `t:<id>`), its devices (`v:<name>`), the one in front of them shown, a terminal named as its tab is. What an agent opens
 * joins that chat's tabs and comes in front of them, whether or not the person looks at that chat
 * now; a page, a diff or a turn's changes is the person's, not listed. Pure over the docs store.
 */
import type { TerminalEntry } from '@localix-code/contracts'
import { terminalNames } from '@localix-code/view'

import { goTo } from '../editor/go-to.ts'
import type { FilesPort } from '../files/files-port.ts'
import { keyIn } from '../lib/project-key.ts'
import type { DocsStore } from './docs-store.ts'
import type { Doc } from './docs.ts'
import { byKind, closed, deviceOf, docKey, fileOf, opened, terminalOf } from './docs.ts'

/** A tab as the tool lists it. */
interface DocTab {
  readonly key: string
  readonly kind: 'file' | 'terminal' | 'device'
  readonly shown: boolean
  readonly detail: string
}

export interface DocsWindow {
  readonly tabs: (chat: string) => readonly DocTab[]
  readonly terminalOf: (chat: string, key: string) => string | null
  readonly fileOf: (chat: string, key: string) => string | null
  readonly openFile: (chat: string, path: string, line: number | null) => string
  readonly openTerminal: (chat: string, id: string) => string
  readonly deviceOf: (chat: string, key: string) => string | null
  readonly openDevice: (chat: string, id: string | null) => string
  readonly close: (chat: string, key: string) => void
}

export interface DocsWindowParts {
  readonly docs: DocsStore
  /** The files of the project in use, whose file an agent asks a line of. */
  readonly files: () => FilesPort
  /** The daemon's terminals as the page last heard them, for their names. */
  readonly terminals: () => readonly TerminalEntry[] | null
  /** Asks the daemon's list again: a terminal an agent opened joins it. */
  readonly relist: () => void
}

const KIND_OF = (doc: Doc): DocTab['kind'] | null =>
  byKind<DocTab['kind'] | null>(doc, {
    file: () => 'file',
    terminal: () => 'terminal',
    diff: () => null,
    compare: () => null,
    image: () => null,
    board: () => null,
    page: () => null,
    // A choice of one never made is the person's.
    device: ({ id }) => (id === null ? null : 'device'),
  })

export function docsWindow(parts: DocsWindowParts): DocsWindow {
  const { docs } = parts
  const find = (chat: string, key: string): Doc | null =>
    docs.get(chat).docs.find((doc) => docKey(doc) === key) ?? null
  const show = (chat: string, doc: Doc): string => {
    docs.change(chat, (now) => opened(now, doc))
    return docKey(doc)
  }
  return {
    tabs: (chat) => {
      const now = docs.get(chat)
      const names = terminalNames(parts.terminals() ?? [])
      return now.docs.flatMap((doc) => {
        const kind = KIND_OF(doc)
        if (kind === null) return []
        const key = docKey(doc)
        const id = terminalOf(doc)
        const named = fileOf(doc) ?? deviceOf(doc) ?? ''
        const detail = id === null ? named : (names.get(id) ?? 'Terminal')
        return [{ key, kind, shown: now.front === key, detail }]
      })
    },
    terminalOf: (chat, key) => {
      const doc = find(chat, key)
      return doc === null ? null : terminalOf(doc)
    },
    fileOf: (chat, key) => {
      const doc = find(chat, key)
      return doc === null ? null : fileOf(doc)
    },
    deviceOf: (chat, key) => {
      const doc = find(chat, key)
      return doc === null ? null : deviceOf(doc)
    },
    openDevice: (chat, id) => show(chat, { kind: 'device', id }),
    openFile: (chat, path, line) => {
      const key = show(chat, { kind: 'file', path })
      // Its editor scrolls the line into view as it shows, now or when that chat is in front.
      if (line !== null) goTo(keyIn(parts.files(), path), { start: line, end: line })
      return key
    },
    openTerminal: (chat, id) => {
      docs.expect(id)
      parts.relist()
      return show(chat, { kind: 'terminal', id })
    },
    close: (chat, key) => docs.change(chat, (now) => closed(now, key)),
  }
}
