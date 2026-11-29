/**
 * A strip over the composer while a subagent works: "2 subagents running · 1 waiting". Pressed,
 * it lists every subagent of the session: its phase, name, time, Stop while it works and Open,
 * which shows its steps in the subagent layer.
 */
import type { SubagentView } from '@localix-acp/contracts'
import { useId, useState } from 'react'

import { Icon } from '../icons/icon.tsx'
import { liveText, subagentName, subagentTime } from '../lib/subagents.ts'
import { useClock } from '../motion/use-clock.ts'
import { PhaseMark, StopSubagent } from '../session/subagents/subagent-card.tsx'
import { useSubagents } from '../session/subagents/subagents-context.tsx'

function Row({ subagent, now }: { readonly subagent: SubagentView; readonly now: number }) {
  const subagents = useSubagents()
  const time = subagentTime(subagent, now)
  return (
    <li className="lx-strip-row">
      <PhaseMark subagent={subagent} />
      <span className="lx-strip-title">{subagentName(subagent)}</span>
      {time ? <span className="lx-strip-time">{time}</span> : null}
      <StopSubagent subagent={subagent} />
      <button
        type="button"
        className="lx-link-button lx-strip-open"
        aria-label={`Open ${subagentName(subagent)}`}
        onClick={() => subagents.open(subagent.id)}
      >
        Open
      </button>
    </li>
  )
}

export function SubagentStrip() {
  const subagents = useSubagents()
  const [open, setOpen] = useState(false)
  const list = useId()
  const words = liveText(subagents.all)
  const now = useClock(words !== '')
  if (!words) return null
  return (
    <section className="lx-strip" aria-label="Subagents">
      <button
        type="button"
        className="lx-strip-head"
        aria-expanded={open}
        aria-controls={list}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="lx-spinner" aria-hidden="true" />
        <span className="lx-strip-title">{words}</span>
        <Icon name="chevron-down" size={12} className="lx-strip-chevron" />
      </button>
      {open ? (
        <ul id={list} className="lx-strip-rows">
          {subagents.all.map((one) => (
            <Row key={one.id} subagent={one} now={now} />
          ))}
        </ul>
      ) : null}
    </section>
  )
}
