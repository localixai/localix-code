/**
 * A subagent as its launching call draws it: its phase's mark (a turning ring while it runs),
 * its name, its time (counting while it works), the step it is on, and Open, which shows its own
 * steps in the subagent layer; while it works, Stop cancels its launching call alone.
 */
import type { Intent, SessionId, SubagentStop, SubagentView } from '@localix-code/contracts'
import { itemId } from '@localix-code/contracts'
import { memo } from 'react'

import { Icon } from '../../icons/icon.tsx'
import { currentStep, PHASES, subagentName, subagentTime } from '../../lib/subagents.ts'
import { ShimmerText } from '../../motion/shimmer-text.tsx'
import { useClock } from '../../motion/use-clock.ts'
import { useSessionScope } from '../session-context.tsx'
import { useSubagentItems, useSubagents } from './subagents-context.tsx'

export function PhaseMark({ subagent }: { readonly subagent: SubagentView }) {
  const face = PHASES[subagent.phase]
  return (
    <span className="lx-tool-mark lx-subagent-mark" data-phase={subagent.phase}>
      {face.live && !face.waits ? <span className="lx-spinner" /> : <Icon name={face.icon} />}
      <span className="lx-sr">{face.words}: </span>
    </span>
  )
}

/** Stop, for a subagent at work: cancels its launching call. */
type Stopping = (session: SessionId, subagent: SubagentView) => Intent | null

/** How each kind of subagent is stopped: its launching call, its own session, or not at all. */
const STOPS: { readonly [K in SubagentStop]: Stopping } = {
  call: (session, subagent) => {
    const tool = itemId(subagent.id)
    return tool ? { type: 'tool.cancel', session, tool } : null
  },
  session: (session, subagent) => ({ type: 'subagent.stop', session, subagent: subagent.id }),
  none: () => null,
}

export function StopSubagent({ subagent }: { readonly subagent: SubagentView }) {
  const scope = useSessionScope()
  const stop = STOPS[subagent.stop](scope.id, subagent)
  if (!stop || !PHASES[subagent.phase].live) return null
  return (
    <button
      type="button"
      className="lx-ghost-button lx-subagent-stop"
      aria-label={`Stop ${subagentName(subagent)}`}
      onClick={() => scope.post(stop)}
    >
      <Icon name="stop" size={12} />
      Stop
    </button>
  )
}

/** The live subagent's current step line; subscribes to session items only while running. */
function LiveStep({
  id,
  title,
  name,
}: {
  readonly id: string
  readonly title: string
  readonly name: string
}) {
  const step = currentStep(useSubagentItems(), id)
  if (!step && title === name) return null
  return <p className="lx-subagent-step">{step ?? title}</p>
}

export const SubagentCard = memo(function SubagentCard({
  subagent,
}: {
  readonly subagent: SubagentView
}) {
  const subagents = useSubagents()
  const live = PHASES[subagent.phase].live
  const now = useClock(live)
  const name = subagentName(subagent)
  const time = subagentTime(subagent, now)
  return (
    <div className="lx-subagent-card" data-phase={subagent.phase}>
      <div className="lx-subagent-head">
        <PhaseMark subagent={subagent} />
        <span className="lx-subagent-name">{live ? <ShimmerText>{name}</ShimmerText> : name}</span>
        {subagent.background ? <span className="lx-subagent-tag">In background</span> : null}
        {time ? <span className="lx-tool-time lx-subagent-time">{time}</span> : null}
      </div>
      {live ? (
        <LiveStep id={subagent.id} title={subagent.title} name={name} />
      ) : subagent.title !== name ? (
        <p className="lx-subagent-step">{subagent.title}</p>
      ) : null}
      <div className="lx-subagent-actions">
        <button
          type="button"
          className="lx-ghost-button"
          onClick={() => subagents.open(subagent.id)}
        >
          Open
          <Icon name="chevron-right" size={12} />
        </button>
        <StopSubagent subagent={subagent} />
      </div>
    </div>
  )
})
