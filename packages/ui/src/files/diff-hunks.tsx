/**
 * A file's change as a compact unified diff: each hunk's header, then its lines highlighted in the
 * theme's syntax hues (carrying parser state separately on the old and new sides so edits inside
 * multiline comments or strings stay accurate) with aligned line numbers in the gutter on a green
 * or red wash. A long change shows its first lines and a button for the rest.
 */
import { highlight } from '@localix-ai/flowdown/highlight'
import type { DiffFile, DiffHunk, DiffLine, LineKind } from '@localix-code/contracts'
import { useMemo, useState } from 'react'

import { languageOf } from '../lib/code-text.ts'

const SHOWN_LINES = 160

const MARK: { readonly [K in LineKind]: string } = { context: ' ', added: '+', removed: '−' }

type LineReader = NonNullable<ReturnType<typeof highlight.lines>>

type HighlightState = LineReader['start']

interface HighlightStep {
  readonly html: string
  readonly oldState: HighlightState
  readonly newState: HighlightState
}

const STEP: {
  readonly [K in LineKind]: (
    reader: LineReader,
    text: string,
    oldState: HighlightState,
    newState: HighlightState,
  ) => HighlightStep
} = {
  removed: (reader, text, oldState, newState) => {
    const read = reader.line(text, oldState)
    return { html: read.html, oldState: read.end, newState }
  },
  added: (reader, text, oldState, newState) => {
    const read = reader.line(text, newState)
    return { html: read.html, oldState, newState: read.end }
  },
  context: (reader, text, oldState, newState) => {
    const readOld = reader.line(text, oldState)
    const readNew = reader.line(text, newState)
    return { html: readNew.html, oldState: readOld.end, newState: readNew.end }
  },
}

/** Highlights each hunk's lines while keeping old-side and new-side lexer states apart. */
function highlightHunks(path: string, hunks: readonly DiffHunk[]): (readonly string[])[] | null {
  const language = languageOf(path)
  const reader = language ? highlight.lines(language.toLowerCase()) : null
  if (!reader) return null
  return hunks.map((hunk) => {
    let oldState = reader.start
    let newState = reader.start
    return hunk.lines.map((line) => {
      const next = STEP[line.kind](reader, line.text, oldState, newState)
      oldState = next.oldState
      newState = next.newState
      return next.html
    })
  })
}

/** Whether a file has only one side's line numbers (pure add or pure delete), saving gutter room. */
function onlySide(hunks: readonly DiffHunk[]): 'added' | 'removed' | undefined {
  let hasOld = false
  let hasNew = false
  for (const hunk of hunks) {
    for (const line of hunk.lines) {
      if (line.old !== null) hasOld = true
      if (line.new !== null) hasNew = true
      if (hasOld && hasNew) return undefined
    }
  }
  if (hasNew && !hasOld) return 'added'
  if (hasOld && !hasNew) return 'removed'
  return undefined
}

function Line({
  line,
  html,
  only,
}: {
  readonly line: DiffLine
  readonly html: string | undefined
  readonly only: 'added' | 'removed' | undefined
}) {
  return (
    <div className="lx-diff-line" data-kind={line.kind} data-only={only}>
      {only === 'added' ? null : <span className="lx-diff-num">{line.old ?? ''}</span>}
      {only === 'removed' ? null : <span className="lx-diff-num">{line.new ?? ''}</span>}
      <span className="lx-diff-mark">{MARK[line.kind]}</span>
      {html === undefined ? (
        <span className="lx-diff-code">{line.text}</span>
      ) : (
        // The highlighter escapes the text and adds only its own spans.
        <span className="lx-diff-code" dangerouslySetInnerHTML={{ __html: html }} />
      )}
    </div>
  )
}

/** Slices `hunks` to at most `budget` lines so syntax highlighting runs only on visible lines. */
function visibleHunks(hunks: readonly DiffHunk[], all: boolean): readonly DiffHunk[] {
  if (all) return hunks
  let budget = SHOWN_LINES
  const shown: DiffHunk[] = []
  for (const hunk of hunks) {
    if (budget <= 0) break
    const lines = hunk.lines.length <= budget ? hunk.lines : hunk.lines.slice(0, budget)
    budget -= lines.length
    shown.push(lines === hunk.lines ? hunk : { ...hunk, lines })
  }
  return shown
}

/**
 * A file's hunks. In the chat they keep to a short scrolling box of their own; a document of its
 * own (`whole`, a diff's tab or sheet) shows them at full length, scrolled by the document.
 */
export function DiffHunks(props: { readonly file: DiffFile; readonly whole?: boolean }) {
  const { file } = props
  const [all, setAll] = useState(false)
  const shown = useMemo(() => visibleHunks(file.hunks, all), [file.hunks, all])
  const coloured = useMemo(() => highlightHunks(file.path, shown), [file.path, shown])
  const only = useMemo(() => onlySide(file.hunks), [file.hunks])
  const total = useMemo(
    () => file.hunks.reduce((sum, hunk) => sum + hunk.lines.length, 0),
    [file.hunks],
  )
  return (
    <div
      className="flowdown lx-markdown lx-diff-hunks"
      data-whole={props.whole ? '' : undefined}
      data-only={only}
    >
      {shown.map((hunk, index) => (
        // Hunks of one patch keep their order: the position is their identity.
        // oxlint-disable-next-line react/no-array-index-key
        <div key={index} className="lx-diff-hunk">
          <div className="lx-diff-header">{hunk.header}</div>
          {hunk.lines.map((line, at) => (
            // oxlint-disable-next-line react/no-array-index-key
            <Line key={at} line={line} html={coloured?.[index]?.[at]} only={only} />
          ))}
        </div>
      ))}
      {!all && total > SHOWN_LINES ? (
        <button type="button" className="lx-link-button lx-diff-more" onClick={() => setAll(true)}>
          Show {total - SHOWN_LINES} more lines
        </button>
      ) : null}
    </div>
  )
}
