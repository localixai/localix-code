/**
 * The workspace on a phone: one thing at a time. The chat fills the screen; a document (a file, a
 * diff, a terminal) rises over it in the ui's one bottom sheet (`phone-sheet.tsx`) with its name
 * in the sheet's head; one of the app's pages (Settings) takes the screen as the side's layer; the
 * side is a drawer from the left. A document opened from the
 * drawer rises over the drawer, which stays as it was (on Git, where the person was), so shutting
 * the sheet (a swipe down, a tap above it, Close, Back: the browser's and the system's gesture)
 * never loses the list it came from. A diff's sheet steps to the next and the previous changed
 * file (‹ ›, "2 of 4") without going back to the list; a pane of a split tab, one at a time on a
 * phone, steps the same way to the split's other panes.
 */

import type { Entry, Group } from '@localix-code/view/git'
import { isFile, rows } from '@localix-code/view/git'
import { useSyncExternalStore } from 'react'

import type { GitFile } from '../files/shapes.ts'
import { gitListMode } from '../git/editing.ts'
import type { Slots } from '../slots.tsx'
import type { Doc } from './docs.ts'
import { byKind, docKey, frontOf } from './docs.ts'
import type { Front, Work } from './front.ts'
import { usePhoneLayers } from './phone-layers.ts'
import { leavesOf } from './pane-tree.ts'
import { frontSplit, paneStepped } from './splits.ts'

/** The drawer, as the workspace keeps it. */
export interface Drawer {
  readonly open: boolean
  readonly set: (open: boolean) => void
}

/** Where a diff's page stands among the changed files, and the step to each side of it. */
export interface DiffSteps {
  /** Its place, from 1, among `total` changed files. */
  readonly at: number
  readonly total: number
  readonly step: (by: 1 | -1) => void
  /** What a step goes to, for its buttons' names: another changed file, or another pane. */
  readonly what?: 'Change' | 'Pane'
}

/** The sheet a phone shows over its chat: its document, how Back shuts it, and a diff's steps. */
export interface PhonePage {
  readonly doc: Doc
  readonly back: () => void
  readonly steps: DiffSteps | null
}

/** The file a diff's page shows; null for any other page. */
const diffPath = (doc: Doc): string | null =>
  byKind<string | null>(doc, {
    diff: (diff) => diff.path,
    file: () => null,
    terminal: () => null,
    compare: () => null,
    image: () => null,
    board: () => null,
    page: () => null,
  })

/** A changed file as a row of the Git view, by its path alone: its place asks nothing else. */
const entryOf = (path: string): Entry => ({
  path,
  from: null,
  status: 'M',
  added: null,
  removed: null,
})

/**
 * The changed files' paths as the Git view lists them with nothing folded: its groups (conflicts,
 * staged, the rest), each its tree or, as a `list`, its flat list; a file in two groups stands
 * where it comes first.
 */
export function stepsOrder(files: readonly GitFile[], list: boolean): readonly string[] {
  const state: { readonly [G in Group]: Entry[] } = { conflicts: [], staged: [], changes: [] }
  for (const { path, index, worktree } of files) {
    const marks = [index, worktree]
    if (marks.includes('ignored')) continue
    if (marks.includes('conflicted')) state.conflicts.push(entryOf(path))
    else if (marks.includes('untracked')) state.changes.push(entryOf(path))
    else {
      if (index !== 'unmodified') state.staged.push(entryOf(path))
      if (worktree !== 'unmodified') state.changes.push(entryOf(path))
    }
  }
  const listed = rows(state, list, new Set()).filter(isFile)
  return [...new Set(listed.map((row) => row.entry.path))]
}

/**
 * The changed file `by` steps from `path` among `changed` (in the Git view's order, wrapping),
 * with `path`'s place; null when `path` is not among them.
 */
export function stepOf(
  changed: readonly string[],
  path: string,
  by: 1 | -1,
): { readonly at: number; readonly to: string } | null {
  const at = changed.indexOf(path)
  if (at < 0) return null
  const to = changed[(at + by + changed.length) % changed.length] ?? path
  return { at: at + 1, to }
}

/** The document in front of the chat, when one is. */
export const pageDoc = (work: Work['docs'], chatFront: boolean): Doc | null =>
  chatFront ? null : frontOf(work)

/** Whether a document stays alive in the session after its phone sheet closes: live workspace
 *  tools (terminals, web pages) stay open; transient previews (files, diffs, compares, board)
 *  close so they never leave a ghost draft pinned in Sessions. */
export const staysOpenOnPhone = (doc: Doc): boolean =>
  byKind<boolean>(doc, {
    file: () => false,
    diff: () => false,
    compare: () => false,
    image: () => false,
    board: () => false,
    terminal: () => true,
    page: () => true,
  })

/** Dismisses a document's sheet on a phone, closing transient previews while keeping live tools. */
export function closePhoneSheet(
  doc: Doc,
  work: Pick<Work, 'close'>,
  front: Pick<Front, 'toChat'>,
): void {
  if (!staysOpenOnPhone(doc)) work.close(docKey(doc))
  front.toChat()
}

/** The phone's sheet over the chat, and the hook every sheet and dialog of the window reports
 *  itself through (`Slots.useLayer`), each layer a step of Back. */
export function usePhoneWork(at: {
  readonly phone: boolean
  readonly drawer: Drawer
  readonly front: Front
  readonly work: Work
  /** The project's changed files. */
  readonly changed: readonly GitFile[]
  /** One of the app's pages (Settings) stands over the chat as the side's layer. */
  readonly layer: boolean
}): { readonly page: PhonePage | null; readonly useLayer: Slots['useLayer'] } {
  const { phone, drawer, front } = at
  const list = useSyncExternalStore(gitListMode.watch, gitListMode.read)
  const doc = phone ? pageDoc(at.work.docs, front.chatFront) : null
  // The document's sheet stands over the drawer it was opened from: it is one of the window's
  // sheets (`phone-layers.ts`), so Back shuts it first and leaves the drawer as it was (on Git,
  // where the person was). The app's page (Settings, its section) is a step of the window's
  // route, under these: Back takes the sheets and the drawer off first, then goes where the
  // entry before names.
  const useLayer = usePhoneLayers(phone, [{ open: drawer.open, close: () => drawer.set(false) }])
  if (doc === null) return { page: null, useLayer }
  const back = () => closePhoneSheet(doc, at.work, front)
  const steps =
    paneStepsOf(at.work) ?? diffStepsOf(doc, () => stepsOrder(at.changed, list), at.front, at.work)
  return { page: { doc, back, steps }, useLayer }
}

/** A split's pane on its page: its place among the split's panes, and the step to the next. */
function paneStepsOf(work: Work): DiffSteps | null {
  const split = frontSplit(work.docs)
  if (split === null) return null
  const leaves = leavesOf(split.tree)
  return {
    at: leaves.indexOf(split.focus) + 1,
    total: leaves.length,
    step: (by) => work.change((now) => paneStepped(now, by)),
    what: 'Pane',
  }
}

/** A diff page's steps: the next file's diff takes its place, so Back still leads to the list. */
function diffStepsOf(doc: Doc, listed: () => readonly string[], front: Front, work: Work) {
  const path = diffPath(doc)
  if (path === null) return null
  const changed = listed()
  const here = stepOf(changed, path, 1)
  if (here === null || changed.length < 2) return null
  return {
    at: here.at,
    total: changed.length,
    step: (by: 1 | -1) => {
      const next = stepOf(changed, path, by)
      if (next === null) return
      front.open({ kind: 'diff', path: next.to })
      work.close(docKey(doc))
    },
  }
}
