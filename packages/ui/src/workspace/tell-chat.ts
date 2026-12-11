/**
 * What the workspace's chat sits beside, told to it as every host tells its own: the file in front
 * and the lines selected in it as the `editor` signal (as VS Code tells its focused editor and the
 * desktop its pane's file), and a terminal in front as the `sight` signal, named as its tab is
 * (`terminalNames`), as the desktop and VS Code tell their terminal. The composer reads both
 * (`useImplicit`) and offers what they name as the message's context, with nothing of the chat's
 * own. A front that is neither tells nothing.
 */
import type { ActiveEditor, ContextRef, TerminalEntry } from '@localix-code/contracts'
import { terminalNames } from '@localix-code/view'
import { useCallback, useEffect, useMemo, useRef } from 'react'

import { useSelected } from '../editor/selection.ts'
import type { PageStore } from '../page/store.ts'
import type { Doc } from './docs.ts'
import { fileOf, terminalOf } from './docs.ts'

/** The file `path` of the project at `folder` as the chat is told of it, with its selection. */
export function activeEditor(
  folder: string,
  path: string,
  selection: ActiveEditor['selection'],
): ActiveEditor {
  const whole = `${folder.replace(/\/+$/, '')}/${path}`
  return { path: whole, label: path.split('/').at(-1) ?? path, language: '', selection }
}

/** The terminal `id` as the chat is told of it: by the name its tab shows. */
export const terminalSight = (id: string, names: ReadonlyMap<string, string>): ContextRef => ({
  kind: 'terminal',
  terminal: names.get(id) ?? 'Terminal',
})

/** Tells `message` through `tell` once each time it changes, and null as the workspace goes. */
function useTold<M>(message: M | null, tell: (message: M | null) => void): void {
  const said = useRef('')
  useEffect(() => {
    const now = JSON.stringify(message)
    if (now === said.current) return
    said.current = now
    tell(message)
  }, [message, tell])
  useEffect(
    () => () => {
      said.current = ''
      tell(null)
    },
    [tell],
  )
}

/**
 * Tells the page's chat what `front` shows: the file and its selection, or the terminal by the
 * name its tab shows among `terminals`, each time it changes.
 */
export function useTellChat(
  store: PageStore,
  folder: string,
  front: Doc | null,
  terminals: readonly TerminalEntry[] | null,
): void {
  const names = useMemo(() => terminalNames(terminals ?? []), [terminals])
  const path = front === null ? null : fileOf(front)
  const terminal = front === null ? null : terminalOf(front)
  const selection = useSelected(path)
  const editor = path === null ? null : activeEditor(folder, path, selection)
  const sight = terminal === null ? null : terminalSight(terminal, names)
  const tellEditor = useCallback(
    (told: ActiveEditor | null) => store.receive({ type: 'editor', editor: told }),
    [store],
  )
  const tellSight = useCallback(
    (told: ContextRef | null) => store.receive({ type: 'sight', sight: told }),
    [store],
  )
  useTold(editor, tellEditor)
  useTold(sight, tellSight)
}
