/**
 * The workspace's open file told to the chat beside it, as VS Code tells its focused editor and
 * the desktop its pane's file: the `editor` signal every page's composer already reads
 * (`useImplicit`), so the file in front, and the lines selected in it, are offered as the
 * message's context with nothing of the chat's own. A front that is no file tells none.
 */
import type { ActiveEditor } from '@localix-code/contracts'
import { useEffect, useRef } from 'react'

import { useSelected } from '../editor/selection.ts'
import type { PageStore } from '../page/store.ts'
import type { Doc } from './docs.ts'
import { byKind } from './docs.ts'

/** The project's path of the file `doc` shows in its editor; none for any other document. */
const fileOf = (doc: Doc | null): string | null =>
  doc === null
    ? null
    : byKind<string | null>(doc, {
        file: (d) => d.path,
        diff: () => null,
        terminal: () => null,
        page: () => null,
        compare: () => null,
      })

/** The file `path` of the project at `folder` as the chat is told of it, with its selection. */
export function activeEditor(
  folder: string,
  path: string,
  selection: ActiveEditor['selection'],
): ActiveEditor {
  const whole = `${folder.replace(/\/+$/, '')}/${path}`
  return { path: whole, label: path.split('/').at(-1) ?? path, language: '', selection }
}

/** Tells the page's chat the file `front` shows and its selection, each time either changes. */
export function useTellEditor(store: PageStore, folder: string, front: Doc | null): void {
  const path = fileOf(front)
  const selection = useSelected(path)
  const said = useRef('')
  useEffect(() => {
    const editor = path === null ? null : activeEditor(folder, path, selection)
    const now = JSON.stringify(editor)
    if (now === said.current) return
    said.current = now
    store.receive({ type: 'editor', editor })
  }, [store, folder, path, selection])
  // A workspace that goes leaves the chat beside nothing.
  useEffect(
    () => () => {
      said.current = ''
      store.receive({ type: 'editor', editor: null })
    },
    [store],
  )
}
