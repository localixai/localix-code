/**
 * What a finished turn changed, under its last row: "N files changed +a −b", and each file as a
 * link with its counts, Open diff and Undo (spanning every call of the turn that changed it).
 * Review all opens every change of the turn in one diff editor. More than five files start folded.
 */
import type { ItemId } from '@localix-code/contracts'
import { memo, useState } from 'react'

import { useCan } from '../abilities.tsx'
import { Icon } from '../icons/icon.tsx'
import { relativeTo, dirname } from '../lib/paths.ts'
import type { FileChange, TurnChanges } from '../lib/turn-changes.ts'
import { fileContext } from '../lib/vscode-context.ts'
import { Collapse } from '../motion/collapse.tsx'
import { FileAnchor } from './links/file-anchor.tsx'
import { useSessionScope } from './session-context.tsx'
import { ChangeActions, ChangeCount } from './tools/change-parts.tsx'

/** From this many files the list starts folded. */
const FOLD_FROM = 6

function FileRow({ file }: { readonly file: FileChange }) {
  const scope = useSessionScope()
  const folder = dirname(relativeTo(file.path, scope.cwd))
  const path = file.path
  const diffs = useCan('diff.open')
  return (
    <li
      className="lx-turn-file"
      data-op={file.op}
      data-vscode-context={fileContext(path, null, false)}
    >
      <FileAnchor target={{ path, lines: null, folder: false }} />
      {folder ? <span className="lx-turn-dir">{folder}</span> : null}
      <ChangeCount added={file.added} removed={file.removed} />
      <ChangeActions
        open={
          diffs
            ? () => scope.post({ type: 'diff.open', session: scope.id, tools: file.tools, path })
            : null
        }
        undo={() => scope.post({ type: 'change.undo', session: scope.id, tools: file.tools, path })}
        undone={file.undone}
      />
    </li>
  )
}

function sameIds(a: readonly ItemId[], b: readonly ItemId[]): boolean {
  return a.length === b.length && a.every((id, at) => id === b[at])
}

function sameFile(a: FileChange, b: FileChange): boolean {
  return (
    a.path === b.path &&
    a.op === b.op &&
    a.added === b.added &&
    a.removed === b.removed &&
    a.undone === b.undone &&
    sameIds(a.tools, b.tools)
  )
}

function sameChanges(
  a: { readonly changes: TurnChanges },
  b: { readonly changes: TurnChanges },
): boolean {
  const left = a.changes
  const right = b.changes
  if (left === right) return true
  if (
    left.before !== right.before ||
    left.added !== right.added ||
    left.removed !== right.removed ||
    left.files.length !== right.files.length ||
    !sameIds(left.tools, right.tools)
  ) {
    return false
  }
  return left.files.every((file, at) => {
    const other = right.files[at]
    return other !== undefined && sameFile(file, other)
  })
}

export const TurnSummary = memo(function TurnSummary({
  changes,
}: {
  readonly changes: TurnChanges
}) {
  const scope = useSessionScope()
  const count = changes.files.length
  const [open, setOpen] = useState(count < FOLD_FROM)
  const reviews = useCan('changes.open')
  return (
    <section className="lx-turn-summary" aria-label="Files changed in this turn">
      <div className="lx-turn-head">
        <button
          type="button"
          className="lx-turn-toggle"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Icon name={open ? 'chevron-down' : 'chevron-right'} size={12} />
          <span>
            {count} {count === 1 ? 'file' : 'files'} changed
          </span>
          <ChangeCount added={changes.added} removed={changes.removed} />
        </button>
        {reviews ? (
          <button
            type="button"
            className="lx-ghost-button"
            onClick={() =>
              scope.post({ type: 'changes.open', session: scope.id, tools: changes.tools })
            }
          >
            <Icon name="diff" size={12} />
            Review all
          </button>
        ) : null}
      </div>
      <Collapse open={open}>
        <ul className="lx-turn-files">
          {changes.files.map((file) => (
            <FileRow key={file.path} file={file} />
          ))}
        </ul>
      </Collapse>
    </section>
  )
}, sameChanges)
