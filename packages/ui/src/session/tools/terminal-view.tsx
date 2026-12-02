/**
 * A command the agent ran: the command line and its folder, the output with its terminal colours
 * (the theme's sixteen), following the end while it runs, and how it exited when not cleanly. A
 * long output keeps its last lines. Copy output takes it without the colours.
 */
import type { ToolBody } from '@localix-code/contracts'
import type { CSSProperties } from 'react'
import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { Icon } from '../../icons/icon.tsx'

import type { AnsiRun } from '../../lib/ansi.ts'
import { parseAnsi, tailLines } from '../../lib/ansi.ts'
import { useSessionScope } from '../session-context.tsx'

type TerminalBody = Extract<ToolBody, { kind: 'terminal' }>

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

function Exit({ exit }: { readonly exit: TerminalBody['exit'] }) {
  if (!exit || (exit.code === 0 && exit.signal === null)) return null
  const words = exit.signal ? `killed by ${exit.signal}` : `exit ${exit.code ?? '?'}`
  return <span className="lx-term-exit">{words}</span>
}

/** Copies what the command printed, its colours dropped. */
function CopyOutput({ output }: { readonly output: string }) {
  const scope = useSessionScope()
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className="lx-ghost-button lx-term-copy"
      onClick={() => {
        scope.post({ type: 'copy', text: plainText(output) })
        setCopied(true)
      }}
      onMouseLeave={() => setCopied(false)}
      onBlur={() => setCopied(false)}
    >
      <Icon name={copied ? 'check' : 'copy'} size={12} />
      {copied ? 'Copied' : 'Copy output'}
    </button>
  )
}

const plainText = (output: string): string =>
  parseAnsi(output)
    .map((run) => run.text)
    .join('')

export const TerminalView = memo(function TerminalView({ body }: { readonly body: TerminalBody }) {
  const box = useRef<HTMLPreElement>(null)
  const { text, hidden } = useMemo(() => tailLines(body.output, MAX_LINES), [body.output])
  const runs = useMemo(() => parseAnsi(text), [text])
  const live = body.exit === null
  useLayoutEffect(() => {
    const node = box.current
    if (node && live) node.scrollTop = node.scrollHeight
  }, [runs, live])
  return (
    <div className="lx-term">
      {body.command ? (
        <div className="lx-term-head">
          <span className="lx-term-prompt" aria-hidden="true">
            $
          </span>
          <code className="lx-term-command">{body.command}</code>
          <Exit exit={body.exit} />
          {body.output ? <CopyOutput output={body.output} /> : null}
        </div>
      ) : null}
      {runs.length > 0 ? (
        <pre ref={box} className="lx-term-output" tabIndex={0} aria-label="Output">
          {hidden > 0 ? (
            <span className="lx-term-hidden">
              {hidden} earlier lines not shown{'\n'}
            </span>
          ) : null}
          {runs.map((run, index) => (
            // Runs of one output, rebuilt whole: the position is their identity.
            // oxlint-disable-next-line react/no-array-index-key
            <span key={index} style={runStyle(run)}>
              {run.text}
            </span>
          ))}
        </pre>
      ) : null}
    </div>
  )
})
