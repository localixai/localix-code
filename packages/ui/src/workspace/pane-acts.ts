/**
 * What the Pane menu's keys and Split View do in the workspace, on the tab shown (docs/windows.md
 * "The keyboard on panes"): a new terminal beside the pane in use (⌘D, ⇧⌘D) where it fits, the keys
 * to the pane on a side (⌥⌘ and an arrow) or the next (⌥⌘], ⌥⌘[), the pane in use zoomed (⇧⌘↩), a
 * divider moved (⌃⌘ and an arrow, ⇧ farther), the tab made even (⌃⌘=), and a pane out to a tab of
 * its own; and the tab menu's Open in Split View and Move Pane to New Tab.
 */
import type { RefObject } from 'react'

import type { WorkDocs } from './docs.ts'
import type { Front, Terminals, Work } from './front.ts'
import { PANE_GAP, PANE_LEAST } from './pane-geometry.ts'
import {
  besideFront,
  dividerMoved,
  equalizedFront,
  frontSplit,
  paneOut,
  paneStepped,
  paneToward,
  tabsOf,
  zoomToggled,
} from './splits.ts'
import type { WorkspaceKeyId } from './key-table.ts'
import type { KeyAble } from './menu-off.ts'
import type { KeyActs } from './use-workspace-keys.ts'

/** A divider's step, and its longer one with Shift, of its branch. */
const STEP = 0.05
const FAR = 0.2

/** Whether the pane in use, drawn inside `root`, splits that way with both parts at their least. */
function roomToSplit(root: HTMLElement | null, across: boolean): boolean {
  const pane = root?.querySelector('[data-pane-focus]') ?? root?.querySelector('[data-pane-room]')
  const rect = pane?.getBoundingClientRect()
  if (rect === undefined) return false
  return (across ? rect.width : rect.height) >= 2 * PANE_LEAST + PANE_GAP
}

/** Split View: the tab in front of several panes gives up the one in use, a zoomed one is drawn
 * whole, a tab alone takes the next tab of the row beside it (else the one before). */
export function splitView(now: WorkDocs): WorkDocs {
  const split = frontSplit(now)
  if (split !== null && now.front !== null)
    return split.zoomed ? zoomToggled(now) : paneOut(now, now.front)
  const keys = tabsOf(now).map((tab) => tab.key)
  const at = now.front === null ? -1 : keys.indexOf(now.front)
  const partner = at < 0 ? undefined : (keys[at + 1] ?? keys[at - 1])
  return partner === undefined ? now : besideFront(now, partner)
}

interface PaneActsOf {
  readonly work: Work
  readonly front: Front
  readonly terminal: Terminals
  readonly root: RefObject<HTMLElement | null>
}

/** What each of the Pane menu's items does to the session's documents, Split View's too. */
const CHANGES: { readonly [K in WorkspaceKeyId]?: (now: WorkDocs) => WorkDocs } = {
  'pane-left': (now) => paneToward(now, 'left'),
  'pane-right': (now) => paneToward(now, 'right'),
  'pane-up': (now) => paneToward(now, 'up'),
  'pane-down': (now) => paneToward(now, 'down'),
  'pane-next': (now) => paneStepped(now, 1),
  'pane-previous': (now) => paneStepped(now, -1),
  zoom: zoomToggled,
  'resize-left': (now) => dividerMoved(now, 'left', STEP),
  'resize-right': (now) => dividerMoved(now, 'right', STEP),
  'resize-up': (now) => dividerMoved(now, 'up', STEP),
  'resize-down': (now) => dividerMoved(now, 'down', STEP),
  'resize-far-left': (now) => dividerMoved(now, 'left', FAR),
  'resize-far-right': (now) => dividerMoved(now, 'right', FAR),
  'resize-far-up': (now) => dividerMoved(now, 'up', FAR),
  'resize-far-down': (now) => dividerMoved(now, 'down', FAR),
  equalize: equalizedFront,
  'pane-out': (now) => (now.front === null ? now : paneOut(now, now.front)),
  split: splitView,
}

/**
 * The Pane menu's acts, and whether each does anything now (its menu item greyed where not): a
 * change to the documents does something when it changes them, a new pane beside the one in use
 * when both parts keep their least.
 */
export function paneActs(of: PaneActsOf): { readonly acts: KeyActs; readonly able: KeyAble } {
  const { work, front, terminal } = of
  const inDoc = !front.chatFront && work.docs.front !== null
  const split = (across: boolean) => () => {
    const beside = work.docs.front
    if (!inDoc || beside === null) return terminal.add()
    if (roomToSplit(of.root.current, across)) terminal.addBeside(beside, across)
  }
  const splits = (across: boolean) => () => !inDoc || roomToSplit(of.root.current, across)
  const changes = Object.entries(CHANGES) as [WorkspaceKeyId, (now: WorkDocs) => WorkDocs][]
  const acts: KeyActs = Object.fromEntries(
    changes.map(([id, how]) => [id, () => (inDoc ? work.change(how) : undefined)]),
  )
  const able: KeyAble = Object.fromEntries(
    changes.map(([id, how]) => [id, () => inDoc && how(work.docs) !== work.docs]),
  )
  return {
    acts: { ...acts, 'split-right': split(true), 'split-down': split(false) },
    able: { ...able, 'split-right': splits(true), 'split-down': splits(false) },
  }
}

/** The tab menu's split items: beside the pane in front, or out of its split, in front. */
export function splitWays(work: Work, front: Front) {
  return {
    splitView: (key: string) => {
      work.change((now) => besideFront(now, key))
      front.toDoc()
    },
    paneOut: (key: string) => {
      work.change((now) => paneOut(now, key))
      front.toDoc()
    },
  }
}

/** The key the tab in front stands for, as the row counts tabs (a split's pane in use). */
export const rowKeys = (now: WorkDocs): readonly string[] => tabsOf(now).map((tab) => tab.key)
