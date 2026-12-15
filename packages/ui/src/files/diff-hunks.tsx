/**
 * A file's change as a compact unified diff: each hunk's header, then its lines with the old and
 * new line numbers in the gutter on a green or red wash. A long change shows its first lines and
 * a button for the rest. The chat's edits and the Git view's diffs draw with it.
 */
import type { DiffFile, DiffLine, LineKind } from '@localix-code/contracts'
import { useState } from 'react'

const SHOWN_LINES = 160

const MARK: { readonly [K in LineKind]: string } = { context: ' ', added: '+', removed: '−' }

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

/**
 * A file's hunks. In the chat they keep to a short scrolling box of their own; a document of its
 * own (`whole`, a diff's tab or sheet) shows them at full length, scrolled by the document.
 */
export function DiffHunks(props: { readonly file: DiffFile; readonly whole?: boolean }) {
  const { file } = props
  const [all, setAll] = useState(false)
  let budget = all ? Number.POSITIVE_INFINITY : SHOWN_LINES
  const total = file.hunks.reduce((sum, hunk) => sum + hunk.lines.length, 0)
  return (
    <div className="lx-diff-hunks" data-whole={props.whole ? '' : undefined}>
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
