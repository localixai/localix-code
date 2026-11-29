/**
 * The work the agent keeps running after its turn, over the composer, a row each: its kind's
 * glyph, what it runs, the last line it printed (dim), how long it has run, and Stop where the
 * harness lets it be stopped alone. A row opens its tool call's body under it (a terminal's
 * output, live). More than two fold into one line, "3 running in background", that unfolds.
 * It stays while the turn is idle: that is what background means.
 */
import type { BackgroundWork, Item, SessionView } from '@localix-acp/contracts'
import { useId, useState } from 'react'

import { Icon } from '../icons/icon.tsx'
import { BACKGROUND, backgroundOf, backgroundText, stopWork } from '../lib/subagents.ts'
import { duration } from '../lib/time.ts'
import { useClock } from '../motion/use-clock.ts'
import { useSessionScope } from '../session/session-context.tsx'
import { ToolBody } from '../session/tools/tool-body.tsx'

/** More rows than this fold into one line. */
const SHOWN = 2

function WorkRow(props: {
  readonly work: BackgroundWork
  readonly tool: Item | undefined
  readonly now: number
}) {
  const { work, tool, now } = props
  const scope = useSessionScope()
  const [open, setOpen] = useState(false)
  const stop = stopWork(work, scope.id)
  const body = tool && 'status' in tool ? tool : null
  return (
    <li className="lx-strip-work">
      <div className="lx-strip-row">
        <button
          type="button"
          className="lx-strip-main"
          aria-expanded={body ? open : undefined}
          disabled={!body}
          onClick={() => setOpen((value) => !value)}
        >
          <Icon name={BACKGROUND[work.kind].icon} size={12} />
          <span className="lx-strip-title lx-strip-mono">{work.title}</span>
          {work.lastLine ? <span className="lx-strip-line">{work.lastLine}</span> : null}
        </button>
        {work.startedAt !== null ? (
          <span className="lx-strip-time">{duration(now - work.startedAt)}</span>
        ) : null}
        {stop ? (
          <button
            type="button"
            className="lx-ghost-button lx-subagent-stop"
            aria-label={`Stop ${work.title}`}
            onClick={() => scope.post(stop)}
          >
            <Icon name="stop" size={12} />
            Stop
          </button>
        ) : null}
      </div>
      {open && body ? (
        <div className="lx-strip-body">
          <ToolBody tool={body} />
        </div>
      ) : null}
    </li>
  )
}

export function BackgroundStrip({ session }: { readonly session: SessionView }) {
  const work = backgroundOf(session)
  const [unfolded, setUnfolded] = useState(false)
  const list = useId()
  const now = useClock(work.length > 0)
  if (work.length === 0) return null
  const folds = work.length > SHOWN
  const rows = (
    <ul id={list} className="lx-strip-rows">
      {work.map((one) => (
        <WorkRow
          key={`${one.kind}:${one.id}`}
          work={one}
          tool={session.items.find((item) => item.id === one.tool)}
          now={now}
        />
      ))}
    </ul>
  )
  return (
    <section className="lx-strip" aria-label="Background work">
      {folds ? (
        <button
          type="button"
          className="lx-strip-head"
          aria-expanded={unfolded}
          aria-controls={list}
          onClick={() => setUnfolded((value) => !value)}
        >
          <Icon name="terminal" size={12} />
          <span className="lx-strip-title">{backgroundText(work.length)}</span>
          <Icon name="chevron-down" size={12} className="lx-strip-chevron" />
        </button>
      ) : null}
      {!folds || unfolded ? rows : null}
    </section>
  )
}
