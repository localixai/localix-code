/**
 * The strip of the session's subagents in the composer's top. Folded, one line: a turning ring
 * while one works (a shield while one waits on the person, a check once all are done), the one it
 * speaks of with what it does now, a dot per subagent in its phase's tone and how many. Unfolded,
 * the tree of them: each under the one that launched it, with its phase, name, the step it is on
 * (or its report's first line once done), how many steps, its time and Stop while it works; a
 * row opens the subagent and folds the strip. Inside a subagent, the line starts with the way back up: one press.
 * It lists the subagents since the person's last message (`agent-tree.ts`).
 */
import type { SubagentView } from '@localix-code/contracts'
import { useMemo, useState } from 'react'

import { Icon } from '../icons/icon.tsx'
import type { AgentNode } from '../lib/agent-tree.ts'
import { agentTree, headOf, listedSubagents, reportLine, stepCount } from '../lib/agent-tree.ts'
import { currentStep, PHASES, subagentName, subagentPath, subagentTime } from '../lib/subagents.ts'
import { useClock } from '../motion/use-clock.ts'
import { PhaseMark, StopSubagent } from '../session/subagents/subagent-card.tsx'
import { useSubagentItems, useSubagents } from '../session/subagents/subagents-context.tsx'
import { Strip } from './strip.tsx'

/** Dots drawn before they fold into `+N`. */
const DOTS = 5

function Doing({ subagent }: { readonly subagent: SubagentView }) {
  const items = useSubagentItems()
  const face = PHASES[subagent.phase]
  if (face.waits) return <>waits for you</>
  if (face.live) return <>{currentStep(items, subagent.id) ?? subagent.title}</>
  return <>{reportLine(subagent.report) ?? face.words}</>
}

function Row(props: { readonly node: AgentNode; readonly now: number; readonly fold: () => void }) {
  const { node, now, fold } = props
  const subagents = useSubagents()
  const { subagent, depth } = node
  const name = subagentName(subagent)
  const steps = stepCount(useSubagentItems(), subagent.id)
  return (
    <li
      className="lx-strip-row"
      data-phase={subagent.phase}
      style={{ paddingLeft: `calc(${depth} * var(--lx-space-4))` }}
    >
      <button
        type="button"
        className="lx-strip-main"
        aria-current={subagents.shown === subagent.id ? 'page' : undefined}
        aria-label={`Open ${name}`}
        onClick={() => {
          fold()
          subagents.open(subagent.id)
        }}
      >
        {depth > 0 ? <span className="lx-strip-branch" aria-hidden="true" /> : null}
        <PhaseMark subagent={subagent} />
        <span className="lx-strip-name">{name}</span>
        <span className="lx-strip-doing">
          <Doing subagent={subagent} />
        </span>
        {steps > 0 ? (
          <span className="lx-strip-count">
            {steps} {steps === 1 ? 'step' : 'steps'}
          </span>
        ) : null}
        <span className="lx-strip-time">{subagentTime(subagent, now)}</span>
      </button>
      <StopSubagent subagent={subagent} />
    </li>
  )
}

function Dots({ listed }: { readonly listed: readonly SubagentView[] }) {
  const more = listed.length - DOTS
  return (
    <span className="lx-strip-dots" aria-hidden="true">
      {listed.slice(0, DOTS).map((one) => (
        <span key={one.id} className="lx-strip-dot" data-phase={one.phase} />
      ))}
      {more > 0 ? <span>+{more}</span> : null}
    </span>
  )
}

/** The way back up from a subagent: to the one that launched it, else the chat. */
function BackUp({ shown }: { readonly shown: string }) {
  const subagents = useSubagents()
  const up = subagentPath(subagents.all, shown).at(-2)
  const where = up ? subagentName(up) : 'chat'
  return (
    <button
      type="button"
      className="lx-strip-back"
      aria-label={`Back to ${where}`}
      title={`Back to ${where}`}
      onClick={() => (up ? subagents.open(up.id) : subagents.close())}
    >
      <Icon name="back" size={12} />
    </button>
  )
}

function markOf(listed: readonly SubagentView[]) {
  if (listed.some((one) => PHASES[one.phase].waits)) return <Icon name="shield" size={12} />
  if (listed.some((one) => PHASES[one.phase].live)) return <span className="lx-spinner" />
  return <Icon name="check" size={12} />
}

export function AgentsStrip() {
  const subagents = useSubagents()
  const items = useSubagentItems()
  const [open, setOpen] = useState(false)
  const listed = useMemo(() => listedSubagents(subagents.all, items), [subagents.all, items])
  const live = listed.some((one) => PHASES[one.phase].live)
  const now = useClock(live)
  const head = headOf(listed)
  if (!head) return null
  const tree = agentTree(listed)
  return (
    <Strip
      label="Subagents"
      mark={markOf(listed)}
      summary={
        <>
          <span className="lx-strip-name">{subagentName(head)}</span>
          <span className="lx-strip-doing">
            <Doing subagent={head} />
          </span>
        </>
      }
      meta={
        <>
          <Dots listed={listed} />
          <span className="lx-strip-count">{listed.length}</span>
        </>
      }
      leading={subagents.shown ? <BackUp shown={subagents.shown} /> : null}
      open={open}
      setOpen={setOpen}
    >
      {tree.map((node) => (
        <Row key={node.subagent.id} node={node} now={now} fold={() => setOpen(false)} />
      ))}
    </Strip>
  )
}
