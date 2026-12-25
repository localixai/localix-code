/**
 * A command the agent ran: its line after a `$`, three lines of it at most, and what it printed
 * with its terminal colours (the theme's sixteen), the last ten lines, which follow the end while it
 * runs. One button under them shows both whole. How it ended stands in the call's own line
 * (`step-facts.ts`), and copying is one of the line's glyphs (`tool-acts.tsx`).
 */
import type { Intent, ToolBody } from '@localix-code/contracts'
import type { CSSProperties, ReactNode } from 'react'
import { memo, useMemo } from 'react'

import type { AnsiRun } from '../../lib/ansi.ts'
import { parseAnsi, tailLines } from '../../lib/ansi.ts'
import { scanLineLinks } from '../../terminals/terminal-links.ts'
import { useSessionScope } from '../session-context.tsx'
import { Clip, ClipPart } from './clip.tsx'

type TerminalBody = Extract<ToolBody, { kind: 'terminal' }>

/** What is drawn of a long output at most: its last lines. */
const MAX_LINES = 400

function runStyle(run: AnsiRun): CSSProperties | undefined {
  const { fg, bg, bold, dim, italic, underline, inverse } = run.style
  const front = inverse ? bg : fg
  const back = inverse ? fg : bg
  const style: CSSProperties = {}
  if (front !== null) style.color = `var(--lx-ansi-${front})`
  if (back !== null) style.backgroundColor = `var(--lx-ansi-${back})`
  if (inverse && front === null) style.color = 'var(--lx-bg)'
  if (inverse && back === null) style.backgroundColor = 'var(--lx-fg)'
  if (bold) style.fontWeight = 600
  if (dim) style.opacity = 0.6
  if (italic) style.fontStyle = 'italic'
  if (underline) style.textDecoration = 'underline'
  return Object.keys(style).length > 0 ? style : undefined
}

/** Renders one ANSI run with clickable URLs and file paths. */
function linkedRun(text: string, cwd: string | null, post: (intent: Intent) => void): ReactNode {
  const hits = scanLineLinks(text, cwd)
  if (hits.length === 0) return text
  const parts: ReactNode[] = []
  let at = 0
  for (const hit of hits) {
    if (hit.start > at) parts.push(text.slice(at, hit.start))
    const raw = text.slice(hit.start, hit.end)
    if ('url' in hit.target) {
      parts.push(
        <a
          key={hit.start}
          href={hit.target.url}
          target="_blank"
          rel="noopener noreferrer"
          className="lx-term-inline-link"
        >
          {raw}
        </a>,
      )
    } else {
      const target = hit.target
      parts.push(
        <button
          key={hit.start}
          type="button"
          className="lx-term-inline-link"
          title={target.path}
          onClick={(event) => {
            event.preventDefault()
            post({
              type: 'file.open',
              path: target.path,
              lines: target.lines,
              side: event.metaKey || event.ctrlKey,
            })
          }}
        >
          {raw}
        </button>,
      )
    }
    at = hit.end
  }
  if (at < text.length) parts.push(text.slice(at))
  return parts
}

export const TerminalView = memo(function TerminalView(props: {
  readonly body: TerminalBody
  /** The body's key, for remembering that it shows whole. */
  readonly id: string
}) {
  const { body, id } = props
  const scope = useSessionScope()
  const output = useMemo(() => body.output.trimEnd(), [body.output])
  const { text, hidden } = useMemo(() => tailLines(output, MAX_LINES), [output])
  const runs = useMemo(() => parseAnsi(text), [text])
  const lines = useMemo(() => text.split('\n').length + hidden, [text, hidden])
  return (
    <Clip id={id} label={lines > 1 ? `Show all ${lines} lines` : 'Show all'}>
      {body.command ? (
        <ClipPart name="command" lines={3}>
          <div className="lx-call-command">
            <span className="lx-call-prompt" aria-hidden="true">
              $
            </span>
            <code>{body.command}</code>
          </div>
        </ClipPart>
      ) : null}
      {text === '' ? null : (
        <ClipPart name="output" lines={10} keep="end">
          <pre className="lx-call-output" aria-label="Output">
            {hidden > 0 ? (
              <span className="lx-call-hidden">
                {hidden} earlier lines not shown{'\n'}
              </span>
            ) : null}
            {runs.map((run, index) => (
              // Runs of one output, rebuilt whole: the position is their identity.
              // oxlint-disable-next-line react/no-array-index-key
              <span key={index} style={runStyle(run)}>
                {linkedRun(run.text, scope.cwd, scope.post)}
              </span>
            ))}
          </pre>
        </ClipPart>
      )}
    </Clip>
  )
})
