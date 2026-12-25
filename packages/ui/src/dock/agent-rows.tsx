/**
 * The session's subagents in the composer's strip (`work-strip.tsx`), as a tree: each under the one
 * that launched it, with its phase, its name, under it the step it is on (or its report's first line
 * once done), its time, and Stop while it works. A row opens the subagent's own work.
 */
import type { SubagentView } from '@localix-code/contracts'

import { agentTree, reportLine } from '../lib/agent-tree.ts'
import { currentStep, PHASES, subagentName, subagentTime } from '../lib/subagents.ts'
import { useClock } from '../motion/use-clock.ts'
import { PhaseMark, StopSubagent } from '../session/subagents/subagent-card.tsx'
import { useSubagentItems, useSubagents } from '../session/subagents/subagents-context.tsx'

/** What a subagent is on, or came to, in a line. */
export function Doing({ subagent }: { readonly subagent: SubagentView }) {
  const items = useSubagentItems()
  const face = PHASES[subagent.phase]
  if (face.waits) return <>waits for you</>
  if (face.live) return <>{currentStep(items, subagent.id) ?? subagent.title}</>
  return <>{reportLine(subagent.report) ?? face.words}</>
}

/** The rows: the time counts here, so a folded strip is not drawn again each second. */
export function AgentRows(props: {
  readonly listed: readonly SubagentView[]
  readonly fold: () => void
}) {
  const { listed, fold } = props
  const subagents = useSubagents()
  const now = useClock(listed.some((one) => PHASES[one.phase].live))
  return agentTree(listed).map(({ subagent, depth }) => {
    const name = subagentName(subagent)
    return (
      <li
        key={subagent.id}
        className="lx-strip-row"
        data-phase={subagent.phase}
        style={{ paddingLeft: `calc(${depth} * var(--lx-space-5))` }}
      >
        <button
          type="button"
          className="lx-strip-main"
          aria-label={`Open ${name}`}
          onClick={() => {
            fold()
            subagents.open(subagent.id)
          }}
        >
          <PhaseMark subagent={subagent} />
          <span className="lx-strip-words">
            <span className="lx-strip-name">{name}</span>
            <span className="lx-strip-doing">
              <Doing subagent={subagent} />
            </span>
          </span>
          <span className="lx-strip-time">{subagentTime(subagent, now)}</span>
        </button>
        <StopSubagent subagent={subagent} />
      </li>
    )
  })
}
