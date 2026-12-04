/**
 * A tool call's change, file by file: a header with the file as a link (its folder dimmed), the
 * lines added and removed, "Open diff" to see it in the editor's own diff view and, once the call
 * finished, Undo to put the file back as it was; then the hunks as a compact
 * unified diff, old and new line numbers in the gutter on a green or red wash. A long file shows
 * its first lines and a button for the rest.
 */
import type { DiffFile, DiffLine, DiffOp, ItemId, LineKind, Lines } from '@localix-code/contracts'
import { memo, useState } from 'react'

import { useCan } from '../../abilities.tsx'
import { Icon } from '../../icons/icon.tsx'
import type { IconName } from '../../lib/icon-names.ts'
import { dirname, relativeTo } from '../../lib/paths.ts'
import { fileContext } from '../../lib/vscode-context.ts'
import { FileAnchor } from '../links/file-anchor.tsx'
import { useSessionScope } from '../session-context.tsx'
import { ChangeActions, ChangeCount } from './change-parts.tsx'

const SHOWN_LINES = 160

const OP_ICON: { readonly [O in DiffOp]: IconName } = {
  add: 'plus',
  delete: 'trash',
  modify: 'edit',
  move: 'move',
  copy: 'copy',
}

const MARK: { readonly [K in LineKind]: string } = { context: ' ', added: '+', removed: '−' }

/** Where the change starts in the new file, so the link opens there. */
function firstLine(file: DiffFile): Lines | null {
  const line = file.hunks[0]?.lines.find((one) => one.new !== null && one.old === null)?.new
  return line ? { start: line, end: line } : null
}

function Line({ line }: { readonly line: DiffLine }) {
  return (
    <div className="lx-diff-line" data-kind={line.kind}>
      <span className="lx-diff-num">{line.old ?? ''}</span>
      <span className="lx-diff-num">{line.new ?? ''}</span>
      <span className="lx-diff-mark">{MARK[line.kind]}</span>
      <span className="lx-diff-code">{line.text}</span>
    </div>
  )
}

function Hunks({ file }: { readonly file: DiffFile }) {
  const [all, setAll] = useState(false)
  let budget = all ? Number.POSITIVE_INFINITY : SHOWN_LINES
  const total = file.hunks.reduce((sum, hunk) => sum + hunk.lines.length, 0)
  return (
    <div className="lx-diff-hunks">
      {file.hunks.map((hunk, index) => {
        if (budget <= 0) return null
        const lines = hunk.lines.slice(0, budget)
        budget -= lines.length
        return (
          // Hunks of one patch keep their order: the position is their identity.
          // oxlint-disable-next-line react/no-array-index-key
          <div key={index} className="lx-diff-hunk">
            <div className="lx-diff-header">{hunk.header}</div>
            {lines.map((line, at) => (
              // oxlint-disable-next-line react/no-array-index-key
              <Line key={at} line={line} />
            ))}
          </div>
        )
      })}
      {!all && total > SHOWN_LINES ? (
        <button type="button" className="lx-link-button lx-diff-more" onClick={() => setAll(true)}>
          Show {total - SHOWN_LINES} more lines
        </button>
      ) : null}
    </div>
  )
}

function FileHeader(props: {
  readonly file: DiffFile
  readonly tool: ItemId
  readonly done: boolean
}) {
  const { file, tool, done } = props
  const scope = useSessionScope()
  const folder = dirname(relativeTo(file.path, scope.cwd))
  const diffs = useCan('diff.open')
  return (
    <div
      className="lx-diff-file-head"
      data-vscode-context={fileContext(file.path, firstLine(file), false)}
    >
      <Icon name={OP_ICON[file.op]} size={12} />
      <span className="lx-diff-path">
        <FileAnchor target={{ path: file.path, lines: firstLine(file), folder: false }} />
        {folder ? <span className="lx-diff-dir">{folder}</span> : null}
      </span>
      <ChangeCount added={file.added} removed={file.removed} />
      <ChangeActions
        open={
          diffs
            ? () =>
                scope.post({ type: 'diff.open', session: scope.id, tools: [tool], path: file.path })
            : null
        }
        undo={
          done
            ? () =>
                scope.post({
                  type: 'change.undo',
                  session: scope.id,
                  tools: [tool],
                  path: file.path,
                })
            : null
        }
      />
    </div>
  )
}

export const DiffView = memo(function DiffView(props: {
  readonly files: readonly DiffFile[]
  readonly tool: ItemId
  /** The call has finished: its change can be undone. */
  readonly done: boolean
}) {
  return (
    <div className="lx-diff">
      {props.files.map((file) => (
        <div key={`${file.from ?? ''}>${file.path}`} className="lx-diff-file">
          <FileHeader file={file} tool={props.tool} done={props.done} />
          {file.hunks.length > 0 ? <Hunks file={file} /> : null}
        </div>
      ))}
    </div>
  )
})
