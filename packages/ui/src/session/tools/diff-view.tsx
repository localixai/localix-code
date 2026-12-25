/**
 * A tool call's change, file by file: a line with the file as a link (its folder dimmed), the
 * lines added and removed, "Open diff" to see it in the editor's own diff view and, once the call
 * finished, Undo to put the file back as it was; then the hunks as a compact unified diff. A call
 * that changed one file has named it in its own line, with these actions, so the hunks stand alone.
 */
import type { DiffFile, DiffOp, ItemId, Lines } from '@localix-code/contracts'
import { memo } from 'react'

import { DiffHunks } from '../../files/diff-hunks.tsx'

import { useCan } from '../../abilities.tsx'
import { Icon } from '../../icons/icon.tsx'
import type { IconName } from '../../lib/icon-names.ts'
import { dirname, relativeTo } from '../../lib/paths.ts'
import { fileContext } from '../../lib/vscode-context.ts'
import { FileAnchor } from '../links/file-anchor.tsx'
import { useSessionScope } from '../session-context.tsx'
import { ChangeActions, ChangeCount } from './change-parts.tsx'

const OP_ICON: { readonly [O in DiffOp]: IconName } = {
  add: 'plus',
  delete: 'trash',
  modify: 'edit',
  move: 'move',
  copy: 'copy',
}

/** Where the change starts in the new file, so the link opens there. */
function firstLine(file: DiffFile): Lines | null {
  const line = file.hunks[0]?.lines.find((one) => one.new !== null && one.old === null)?.new
  return line ? { start: line, end: line } : null
}

function FileHeader(props: {
  readonly file: DiffFile
  readonly tool: ItemId
  readonly done: boolean
  readonly undone: boolean
}) {
  const { file, tool, done, undone } = props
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
        undone={undone}
      />
    </div>
  )
}

export const DiffView = memo(function DiffView(props: {
  readonly files: readonly DiffFile[]
  readonly tool: ItemId
  /** The call has finished: its change can be undone. */
  readonly done: boolean
  /** The files whose change was put back. */
  readonly undone: readonly string[] | undefined
}) {
  const several = props.files.length > 1
  return (
    <div className="lx-diff">
      {props.files.map((file) => (
        <div key={`${file.from ?? ''}>${file.path}`} className="lx-diff-file">
          {several ? (
            <FileHeader
              file={file}
              tool={props.tool}
              done={props.done}
              undone={props.undone?.includes(file.path) ?? false}
            />
          ) : null}
          {file.hunks.length > 0 ? <DiffHunks file={file} /> : null}
        </div>
      ))}
    </div>
  )
})
