/**
 * How each drawn file is shown, by its key in its project (`keyIn`): a file Markdown draws, an HTML
 * page or a picture written as text (an svg) opens drawn, and turns to its text and back (⇧⌘V, or
 * the file's turn button beside its tabs or in its sheet's head). One answer per file, kept while
 * the page lives, so the editor and the button that turns it read the same; a file not yet turned
 * is drawn.
 */
import { useSyncExternalStore } from 'react'

import type { FileView } from '../files/file-text.tsx'
import { isMarkdown } from '../files/file-text.tsx'
import { hasTextWay } from '../files/media.ts'
import { isPage } from '../files/page-view.tsx'
import { LruMap } from '../lib/lru.ts'
import { chordWords } from '../workspace/keys.ts'

/** The chord that turns a drawn file, as the editor hears it. */
export const TURN_KEYS = 'cmd+shift+v'

const views = new LruMap<string, FileView>(100)
const listeners = new Set<() => void>()

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Whether `path` is a file that opens drawn, with its text a turn away. */
export const isDrawn = (path: string): boolean =>
  isMarkdown(path) || isPage(path) || hasTextWay(path)

/** How the file of key `id` is shown now: drawn until it is turned. */
export const viewOf = (id: string): FileView => views.peek(id) ?? 'preview'

/** Shows the file of key `id` drawn or as its text. */
export function showAs(id: string, view: FileView): void {
  if (viewOf(id) === view) return
  views.set(id, view)
  for (const listener of listeners) listener()
}

/** Turns the file of key `id` between drawn and its text. */
export function turn(id: string): void {
  showAs(id, viewOf(id) === 'preview' ? 'code' : 'preview')
}

/** How the file of key `id` is shown, as it changes. */
export function useFileView(id: string): FileView {
  return useSyncExternalStore(subscribe, () => viewOf(id))
}

/** What the turn button of a file shown as `view` says it does, with its key where keys are. */
export function turnWords(view: FileView): { readonly label: string; readonly title: string } {
  const label = view === 'preview' ? 'Show Text' : 'Show Preview'
  const chord = chordWords(TURN_KEYS)
  return { label, title: chord === '' ? label : `${label} (${chord})` }
}
