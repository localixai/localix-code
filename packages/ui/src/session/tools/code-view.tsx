/**
 * A tool's code body: the lines coloured by flowdown's highlighter in the theme's syntax hues,
 * a gutter of their file's line numbers that stays put while the code scrolls sideways, the
 * editor's font, and at most 12 lines until "Show all N lines" (kept per body for the session),
 * or every line for a file opened to be read (`whole`).
 * A language the highlighter does not know is drawn plain.
 */
import { highlight } from '@localix-ai/flowdown/highlight'
import { memo, useMemo } from 'react'

import type { CodeText } from '../../lib/code-text.ts'
import { useShowAll } from '../activity/activity-context.tsx'

/** The lines a body shows before it is asked to show all. */
const SHOWN = 12

/** Each line's HTML, carrying the highlighter's state across lines; null when unknown. */
function colour(language: string | null, lines: CodeText['lines']): string[] | null {
  const reader = language ? highlight.lines(language.toLowerCase()) : null
  if (!reader) return null
  let state = reader.start
  return lines.map((line) => {
    const read = reader.line(line.text, state)
    state = read.end
    return read.html
  })
}

export const CodeView = memo(function CodeView(props: {
  readonly code: CodeText
  /** The body's key, for remembering that it shows whole. */
  readonly id: string
  /** Every line at once, with no "Show all": a file opened to be read. */
  readonly whole?: boolean
}) {
  const { code, id, whole = false } = props
  const [shownAll, showAll] = useShowAll(id)
  const total = code.lines.length
  // A line or two past the cut are shown: a button for them would take their room.
  const long = !whole && total > SHOWN + 2
  const cut = long && !shownAll
  const lines = useMemo(() => (cut ? code.lines.slice(0, SHOWN) : code.lines), [cut, code.lines])
  const html = useMemo(() => colour(code.language, lines), [code.language, lines])
  const widest = String(code.lines.at(-1)?.number ?? 0).length
  return (
    <figure
      className="flowdown lx-markdown lx-codeview"
      data-language={code.language ?? undefined}
      data-numbered={code.numbered ? '' : undefined}
      data-cut={cut ? '' : undefined}
      data-whole={long && !cut ? '' : undefined}
      style={{ ['--lx-gutter-ch' as string]: `${Math.max(2, widest)}ch` }}
    >
      <pre className="lx-codeview-pre">
        <code className={code.language ? `language-${code.language}` : undefined}>
          {lines.map((line, index) => {
            const coloured = html?.[index]
            return (
              // Lines keep their order: the position is their identity.
              // oxlint-disable-next-line react/no-array-index-key
              <span key={index} className="lx-codeview-line">
                {code.numbered ? (
                  <span className="lx-codeview-num" data-n={line.number ?? ''} aria-hidden="true" />
                ) : null}
                {coloured === undefined ? (
                  <span className="lx-codeview-text">{line.text}</span>
                ) : (
                  // The highlighter escapes the text and adds only its own spans.
                  <span
                    className="lx-codeview-text"
                    dangerouslySetInnerHTML={{ __html: coloured }}
                  />
                )}
                {'\n'}
              </span>
            )
          })}
        </code>
      </pre>
      {long ? (
        <button
          type="button"
          className="lx-link-button lx-more"
          aria-expanded={!cut}
          onClick={() => showAll(cut)}
        >
          {cut ? `Show all ${total} lines` : 'Show less'}
        </button>
      ) : null}
    </figure>
  )
})
