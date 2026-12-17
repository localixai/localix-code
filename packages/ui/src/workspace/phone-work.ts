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
import { chatName } from './window-title.ts'
import type { Route, ViewState } from '@localix-code/contracts'

import type { Slots } from '../slots.tsx'
import type { Doc } from './docs.ts'
import { byKind, docKey, frontOf } from './docs.ts'
import type { Front, Work } from './front.ts'
import { usePhoneLayers } from './phone-layers.ts'
import { backPlaces, usePlacesOver } from './places-over.ts'
import { leavesOf } from './pane-tree.ts'
import { frontSplit, paneStepped } from './splits.ts'
import { chatOf } from './route.ts'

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
    board: () => null,
    page: () => null,
  })

/** Two paths in the order of the Git view's tree: a folder's files before the files beside it. */
export function treeOrder(a: string, b: string): number {
  const left = a.split('/')
  const right = b.split('/')
  for (let at = 0; at < Math.min(left.length, right.length); at += 1) {
    if (left[at] === right[at]) continue
    const leftDir = at < left.length - 1
    const rightDir = at < right.length - 1
    if (leftDir !== rightDir) return leftDir ? -1 : 1
    return (left[at] ?? '').localeCompare(right[at] ?? '')
  }
  return left.length - right.length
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

/** The phone's sheet over the chat, and the hook every sheet and dialog of the window reports
 *  itself through (`Slots.useLayer`), each layer a step of Back. */
export function usePhoneWork(at: {
  readonly phone: boolean
  readonly drawer: Drawer
  readonly front: Front
  readonly work: Work
  /** The project's changed files, in the Git view's order. */
  readonly changed: readonly string[]
  /** One of the app's pages (Settings) stands over the chat as the side's layer. */
  readonly layer: boolean
}): { readonly page: PhonePage | null; readonly useLayer: Slots['useLayer'] } {
  const { phone, drawer, front } = at
  const placesOver = usePlacesOver()
  const doc = phone ? pageDoc(at.work.docs, front.chatFront) : null
  // The document's sheet stands over the drawer it was opened from: it is one of the window's
  // sheets (`phone-layers.ts`), so Back shuts it first and leaves the drawer as it was (on Git,
  // where the person was). The app's page (Settings, its section) is a step of the window's
  // route, under these: Back takes the sheets and the drawer off first, then goes where the
  // entry before names.
  const back = front.toChat
  const useLayer = usePhoneLayers(phone, [
    { open: drawer.open, close: () => drawer.set(false) },
    // A page of places over the drawer's pages: Back shows the one before it, then the drawer.
    { open: drawer.open && placesOver, close: backPlaces },
  ])
  if (doc === null) return { page: null, useLayer }
  const steps = paneStepsOf(at.work) ?? diffStepsOf(doc, at.changed, at.front, at.work)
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
function diffStepsOf(doc: Doc, changed: readonly string[], front: Front, work: Work) {
  const path = diffPath(doc)
  const here = path === null ? null : stepOf(changed, path, 1)
  if (path === null || here === null || changed.length < 2) return null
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

/** What the phone's top line says: the chat's name over "project · machine". */
export function phoneTitleOf(at: {
  readonly view: Pick<ViewState, 'sessions'>
  readonly route: Route
  readonly folder: string
  readonly machine: string | undefined
}): { readonly title: string; readonly place: string; readonly fresh: boolean } {
  // A chat not sent yet is "New chat": the phone has one chat on its screen, not a work session.
  const chosen = chatOf(at.route)
  const title =
    chosen === null ? 'New chat' : chatName({ sessions: at.view.sessions, chosen }, at.folder)
  const project = at.folder.split('/').filter(Boolean).at(-1) ?? at.folder
  // No project (a phone with no machine yet): the machine's name alone.
  const place = [project, at.machine].filter(Boolean).join(' · ')
  return { title, place, fresh: chosen === null }
}
