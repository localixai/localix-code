/**
 * The pieces a changed file's line shares, in a tool's diff and in a turn's summary: the lines
 * added and removed (`+12 −3`), and its actions, "Open diff" and Undo. Undo is asked once: the
 * host puts the file back as one undoable edit, so the button then reads Undone and rests.
 */
import { useState } from 'react'

import { Icon } from '../../icons/icon.tsx'

export function ChangeCount({
  added,
  removed,
}: {
  readonly added: number
  readonly removed: number
}) {
  return (
    <span className="lx-diff-count">
      {added > 0 ? <span className="lx-added">+{added}</span> : null}
      {removed > 0 ? <span className="lx-removed">−{removed}</span> : null}
    </span>
  )
}

export interface ChangeActionsProps {
  /** Null when the host has no diff view to open it in. */
  readonly open: (() => void) | null
  /** Null while the change cannot be undone yet (its call still works). */
  readonly undo: (() => void) | null
  /** Icons alone, the words in their tooltips: a summary's narrow rows. */
  readonly compact?: boolean
}

export function ChangeActions({ open, undo, compact = false }: ChangeActionsProps) {
  const [undone, setUndone] = useState(false)
  return (
    <span className="lx-change-actions" data-compact={compact ? '' : undefined}>
      {open ? (
        <button
          type="button"
          className="lx-ghost-button"
          title="Open diff"
          aria-label={compact ? 'Open diff' : undefined}
          onClick={open}
        >
          <Icon name="diff" size={12} />
          {compact ? null : 'Open diff'}
        </button>
      ) : null}
      {undo ? (
        <button
          type="button"
          className="lx-ghost-button"
          title={undone ? 'Undone' : 'Undo this change'}
          aria-label={compact ? (undone ? 'Undone' : 'Undo') : undefined}
          disabled={undone}
          onClick={() => {
            undo()
            setUndone(true)
          }}
        >
          <Icon name={undone ? 'check' : 'undo'} size={12} />
          {compact ? null : undone ? 'Undone' : 'Undo'}
        </button>
      ) : null}
    </span>
  )
}
