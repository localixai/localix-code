/**
 * The documents' row and the terminal as drag places (`drag/`). A tab drags as itself: over
 * another tab it marks the spot before it and drops there; over the row's empty end it goes last.
 * A file of the project dropped on the row or a tab opens there, before that tab. A file or
 * tab let go outside the window, where nothing took it, is torn out into a window of its own
 * (`tear-out.ts`); let go on another open window's row, it moves there (`tab-carry.ts`). A file or folder dropped on a terminal is typed at its prompt as its path, quoted for the shell, as a
 * terminal does with a file dropped from the computer.
 */
import type { Intent } from '@localix-code/contracts'
import type { DragEvent, ReactNode } from 'react'

import { absolute } from '../drag/payload.ts'
import { shellQuoted } from '../drag/rules.ts'
import type { DragTab } from '../drag/payload.ts'
import type { DropRule } from '../drag/use-drag.ts'
import { useDragSource, useDropTarget } from '../drag/use-drag.ts'
import type { Doc } from './docs.ts'
import { docKey } from './docs.ts'
import { carriedText, foreignCarry, PAGE, takenElsewhere, tellTaken } from './tab-carry.ts'
import { dragBegun, dragEndOf, tornOut } from './tear-out.ts'

/** What the row's places do: open a file, move a tab. */
export interface DocDrag {
  readonly open: (doc: Doc) => void
  readonly move: (key: string, before: string | null) => void
  /** A tab let go outside the window, where no place took it: into a window of its own. */
  readonly tearOut?: (key: string) => void
  /** The row's work session, where the page has other windows: a tab's drag carries it there. */
  readonly session?: string
}

/** Opens another window's tab before `before`, and tells that window it lives here now. */
function takeForeign(drag: DocDrag, tab: DragTab, before: string | null): boolean {
  const carry = foreignCarry(tab)
  if (carry === null || tab.from === undefined) return false
  drag.open(carry.doc)
  drag.move(docKey(carry.doc), before)
  tellTaken(tab.from, tab.key)
  return true
}

/** The rule of the spot before `before` (the row's end when null). */
function spotRule(drag: DocDrag, before: string | null): DropRule {
  return {
    takes: ({ kind, payload }) => {
      if (kind === 'tab')
        return payload !== null && 'tab' in payload && payload.tab.key === before ? null : 'move'
      if (kind !== 'entries' || payload === null || !('entries' in payload)) return null
      return payload.entries.some((entry) => !entry.folder) ? 'link' : null
    },
    drop: ({ payload }) => {
      if (payload === null) return
      if ('tab' in payload) {
        if (takeForeign(drag, payload.tab, before)) return
        return drag.move(payload.tab.key, before)
      }
      if (!('entries' in payload)) return
      for (const entry of payload.entries.filter((each) => !each.folder)) {
        const doc: Doc = { kind: 'file', path: entry.path }
        drag.open(doc)
        drag.move(docKey(doc), before)
      }
    },
  }
}

/** A tab's drag and drop: it drags as itself and takes a drop before itself. */
export function useTabDrag(drag: DocDrag | undefined, tab: DragTab, doc: Doc) {
  const session = drag?.session
  const carried: DragTab =
    session === undefined ? tab : { ...tab, from: PAGE, carry: carriedText(doc, session) }
  const source = useDragSource(() => ({
    payload: { tab: carried },
    names: [tab.label],
    folder: false,
  }))
  const target = useDropTarget(
    drag ? spotRule(drag, tab.key) : { takes: () => null, drop: () => undefined },
  )
  if (drag === undefined) return { props: {}, before: false }
  const { tearOut } = drag
  const onDragStart = (event: DragEvent) => {
    dragBegun()
    source.onDragStart(event)
  }
  const onDragEnd = (event: DragEvent) => {
    source.onDragEnd()
    // Taken by another window's row: that window says so, and this one closes it then.
    if (takenElsewhere(event.dataTransfer?.dropEffect)) return
    if (tearOut && tornOut(dragEndOf())) tearOut(tab.key)
  }
  return {
    props: { ...source, ...target.props, onDragStart, onDragEnd },
    before: target.over !== null,
  }
}

/** The row's empty end: a tab goes last, a file opens last. */
export function useRowDrop(drag: DocDrag | undefined) {
  const target = useDropTarget(
    drag ? spotRule(drag, null) : { takes: () => null, drop: () => undefined },
  )
  return target.props
}

/** A terminal as a place to drop paths: each typed at its prompt, quoted, with a space after. */
export function TerminalDrop(props: {
  readonly post: (intent: Intent) => void
  readonly children: ReactNode
}) {
  const target = useDropTarget({
    takes: ({ kind }) => (kind === 'entries' ? 'copy' : null),
    drop: ({ payload }) => {
      if (payload === null || !('entries' in payload)) return
      const text = `${payload.entries.map((entry) => shellQuoted(absolute(entry))).join(' ')} `
      props.post({ type: 'term.keys', keys: [{ type: 'paste', text }] })
    },
  })
  return (
    <div
      className={target.over === null ? 'absolute inset-0' : 'lx-drop-terminal absolute inset-0'}
      {...target.props}
    >
      {props.children}
    </div>
  )
}
