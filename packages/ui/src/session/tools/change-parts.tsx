/**
 * The pieces a changed file's line shares, in a tool's diff and in a turn's summary: the lines
 * added and removed (`+12 −3`), and its actions, "Open diff" and Undo, glyphs alone. The host puts the file back
 * as one undoable edit; only once it did does the button read Undone and rest. An undo that was
 * refused (the file has changed since) leaves Undo, the chat saying why.
 */
import { IconButton } from '../../controls/button.tsx'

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
  /** The file was put back. */
  readonly undone: boolean
}

export function ChangeActions({ open, undo, undone }: ChangeActionsProps) {
  return (
    <span className="lx-change-actions">
      {open ? <IconButton icon="diff" label="Open diff" size="sm" onClick={open} /> : null}
      {undo ? (
        <IconButton
          icon={undone ? 'check' : 'undo'}
          label={undone ? 'Undone' : 'Undo'}
          size="sm"
          disabled={undone}
          onClick={undo}
        />
      ) : null}
    </span>
  )
}
