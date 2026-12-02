/**
 * The work the agent keeps running after its turn, a strip in the composer's top. Folded: what
 * runs (the first one, with the last line it printed, dim) and how many. Unfolded, a row each:
 * its kind's glyph, what it runs, its last line, how long it has run, and Stop where the harness
 * lets it be stopped alone; a row opens its tool call's body under it (a terminal's output,
 * live). A subagent in the background is listed once, in the subagents' strip, not here. It stays
 * while the turn is idle: that is what background means.
 */
import type { BackgroundWork, Item, SessionView } from '@localix-code/contracts'
import { useState } from 'react'

import { Icon } from '../icons/icon.tsx'
import { BACKGROUND, backgroundOf, stopWork } from '../lib/subagents.ts'
import { duration } from '../lib/time.ts'
import { useClock } from '../motion/use-clock.ts'
import { useSessionScope } from '../session/session-context.tsx'
import { ToolBody } from '../session/tools/tool-body.tsx'
import { Strip } from './strip.tsx'

/** The background work this strip lists: everything but subagents. */
const listed = (session: SessionView): BackgroundWork[] =>
  backgroundOf(session).filter((work) => !BACKGROUND[work.kind].agent)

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
          <span className="lx-strip-name lx-strip-mono">{work.title}</span>
          <span className="lx-strip-doing lx-strip-mono">{work.lastLine ?? ''}</span>
          {work.startedAt !== null ? (
            <span className="lx-strip-time">{duration(now - work.startedAt)}</span>
          ) : null}
        </button>
        {stop ? (
          <button
            type="button"
            className="lx-strip-stop"
            aria-label={`Stop ${work.title}`}
            title={`Stop ${work.title}`}
            onClick={() => scope.post(stop)}
          >
            <Icon name="stop" size={12} />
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
  const work = listed(session)
  const [open, setOpen] = useState(false)
  const now = useClock(work.length > 0)
  const first = work[0]
  if (!first) return null
  return (
    <Strip
      label="Background work"
      mark={<Icon name="terminal" size={12} />}
      summary={
        <>
          <span className="lx-strip-name lx-strip-mono">{first.title}</span>
          <span className="lx-strip-doing lx-strip-mono">{first.lastLine ?? ''}</span>
        </>
      }
      meta={
        <span className="lx-strip-count">
          {work.length > 1 ? `${work.length} in background` : 'in background'}
        </span>
      }
      open={open}
      setOpen={setOpen}
    >
      {work.map((one) => (
        <WorkRow
          key={`${one.kind}:${one.id}`}
          work={one}
          tool={session.items.find((item) => item.id === one.tool)}
          now={now}
        />
      ))}
    </Strip>
  )
}
