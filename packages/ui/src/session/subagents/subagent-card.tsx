/**
 * A subagent as its launching call draws it, one thing to press that opens its own work in the
 * subagent layer: its phase's mark (a turning ring while it runs), its name, its time (counting
 * while it works) and the step it is on. And the parts every other place of a subagent takes: its mark, its facts in a line, its Stop.
 */
import type { Intent, SessionId, SubagentStop, SubagentView } from '@localix-code/contracts'
import { itemId } from '@localix-code/contracts'
import { memo } from 'react'

import { IconButton } from '../../controls/button.tsx'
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

/** What stops this subagent alone; null once it is done, or where its harness has no such stop. */
export function useStopSubagent(subagent: SubagentView): (() => void) | null {
  const scope = useSessionScope()
  const stop = STOPS[subagent.stop](scope.id, subagent)
  return stop === null || !PHASES[subagent.phase].live ? null : () => scope.post(stop)
}

/** Stop at a line's end, a glyph as every act of a row is. */
export function StopSubagent({ subagent }: { readonly subagent: SubagentView }) {
  const stop = useStopSubagent(subagent)
  if (stop === null) return null
  const label = `Stop ${subagentName(subagent)}`
  return (
    <IconButton icon="stop" size="sm" label={label} className="lx-subagent-stop" onClick={stop} />
  )
}

/** How it stands in one line: its phase, how long it has worked and how many steps it took. */
export function SubagentFacts(props: { readonly subagent: SubagentView; readonly steps: number }) {
  const { subagent, steps } = props
  const face = PHASES[subagent.phase]
  const now = useClock(face.live)
  const count = steps === 0 ? '' : `${String(steps)} ${steps === 1 ? 'step' : 'steps'}`
  return (
    <span className="lx-subagent-facts">
      {[face.words, subagentTime(subagent, now), count].filter(Boolean).join(' · ')}
    </span>
  )
}

/** What it is on now, or what it was asked; subscribes to the session's items only while it runs. */
function LiveStep({ subagent }: { readonly subagent: SubagentView }) {
  return <>{currentStep(useSubagentItems(), subagent.id) ?? subagent.title}</>
}

/** One line of the chat, pressed as a whole to go into the subagent's own work: its mark and name,
 *  its time and a chevron; under the name what it is on. Its Stop is in the composer's strip and on its own page. */
export const SubagentCard = memo(function SubagentCard({
  subagent,
}: {
  readonly subagent: SubagentView
}) {
  const subagents = useSubagents()
  const { live } = PHASES[subagent.phase]
  const now = useClock(live)
  const name = subagentName(subagent)
  return (
    <div className="lx-subagent-card" data-phase={subagent.phase}>
      <button
        type="button"
        className="lx-subagent-open"
        aria-label={`Open ${name}`}
        onClick={() => subagents.open(subagent.id)}
      >
        <PhaseMark subagent={subagent} />
        <span className="lx-subagent-words">
          <span className="lx-subagent-name">
            {live ? <ShimmerText>{name}</ShimmerText> : name}
          </span>
          {live || subagent.title !== name ? (
            <span className="lx-subagent-step">
              {live ? <LiveStep subagent={subagent} /> : subagent.title}
            </span>
          ) : null}
        </span>
        <span className="lx-tool-time lx-subagent-time">{subagentTime(subagent, now)}</span>
        <Icon name="chevron-right" size={14} className="lx-subagent-go" />
      </button>
    </div>
  )
})
