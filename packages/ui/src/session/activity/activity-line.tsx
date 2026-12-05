/**
 * A run of tool calls, with the thoughts between them, as one quiet line in the conversation:
 * while a call works the line names it and shimmers, with `3/12` beside it; when all are done the
 * summary ("Read 4 files, searched 2 patterns, ran 1 command") rises into its place out of a blur,
 * with how long the calls took. A failure count stands in the error tone, a wait for permission
 * says so. Pressed, the line unfolds its steps under it, in the conversation, and pressed again
 * folds them away; they are drawn only once first opened. A lone call with nothing to show is the
 * line alone, a lone call with something to show is its own step (no chain line around it), and a
 * lone call that launched a subagent is that subagent's card.
 */
import type { ItemId } from '@localix-code/contracts'
import { memo, useId, useRef, useState } from 'react'

import { Icon } from '../../icons/icon.tsx'
import type { Step } from '../../lib/rows.ts'
import { chainTools } from '../../lib/rows.ts'
import type { ChainFacts } from '../../lib/tool-face.ts'
import { chainFace, chainFacts, hasDetail } from '../../lib/tool-face.ts'
import { toolTime } from '../../lib/time.ts'
import { BlurWords } from '../../motion/blur-words.tsx'
import { Collapse } from '../../motion/collapse.tsx'
import { ShimmerText } from '../../motion/shimmer-text.tsx'
import { useSessionScope } from '../session-context.tsx'
import { SubagentCard } from '../subagents/subagent-card.tsx'
import { useSubagents } from '../subagents/subagents-context.tsx'
import { ToolFace } from '../tools/tool-face.tsx'
import { ActivitySteps, ToolStep } from './activity-steps.tsx'

/** What a chain's line says beside its words: progress, a wait, failures, then its time. */
function FactsView(props: {
  readonly facts: ChainFacts
  readonly live: boolean
  readonly elapsed: number
}) {
  const { facts, live, elapsed } = props
  const time = live ? null : toolTime(elapsed)
  return (
    <span className="lx-activity-facts">
      {live && facts.total > 1 ? (
        <span className="lx-activity-count">
          {facts.ended}/{facts.total}
        </span>
      ) : null}
      {facts.waiting > 0 ? (
        <span className="lx-activity-waiting">
          <Icon name="shield" size={12} />
          Waiting
        </span>
      ) : null}
      {facts.failed > 0 ? <span className="lx-activity-failed">{facts.failed} failed</span> : null}
      {time ? <span className="lx-activity-time">{time}</span> : null}
    </span>
  )
}

/** The chain's words: the call at work shimmering, or the summary settling once it is done. */
function useChainTitle(steps: readonly Step[]) {
  const scope = useSessionScope()
  const face = chainFace(steps, scope.asked, scope.cwd)
  const facts = chainFacts(steps, scope.asked)
  const wasLive = useRef(face.live)
  const settledFromLive = wasLive.current && !face.live
  if (face.live) wasLive.current = true
  const title = face.live ? (
    <ShimmerText key={face.title}>{face.title}</ShimmerText>
  ) : (
    <BlurWords key={face.title} text={face.title} animate={settledFromLive || wasLive.current} />
  )
  return { face, facts, title }
}

function LineView({ steps }: { readonly id: ItemId; readonly steps: readonly Step[] }) {
  const subagents = useSubagents()
  const [open, setOpen] = useState(false)
  const body = useId()
  const { face, facts, title } = useChainTitle(steps)
  const tools = chainTools(steps)
  const only = tools.length === 1 && steps.length === 1 ? tools[0] : undefined
  const launched = only ? subagents.byId.get(only.id) : undefined
  if (launched) return <SubagentCard subagent={launched} />
  const still = only !== undefined && !hasDetail(only)
  const content = (
    <>
      <ToolFace {...face} title={title} elapsed={0} />
      <FactsView facts={facts} live={face.live} elapsed={face.elapsed} />
      {still ? null : <Icon name="chevron-right" size={12} className="lx-activity-chevron" />}
    </>
  )
  if (still) return <div className="lx-activity-line">{content}</div>
  // One call with something to show is that call's own step: a chain line around a single step
  // would only fold the same thing twice.
  const step = steps[0]
  if (only && step && 'tool' in step) {
    return (
      <div className="lx-activity-chain">
        <ToolStep tool={only} nested={step.children} open={false} />
      </div>
    )
  }
  return (
    <div className="lx-activity-chain">
      <button
        type="button"
        className="lx-activity-line"
        data-state={face.state}
        aria-expanded={open}
        aria-controls={body}
        onClick={() => setOpen((was) => !was)}
      >
        {content}
      </button>
      <Collapse open={open} id={body} lazy className="lx-activity-fold">
        <ActivitySteps steps={steps} />
      </Collapse>
    </div>
  )
}

/** Whether two step lists draw the same: the same calls and thoughts, each unchanged. */
function sameSteps(a: readonly Step[], b: readonly Step[]): boolean {
  if (a.length !== b.length) return false
  return a.every((step, index) => {
    const other = b[index]
    if (!other) return false
    if ('tool' in step && 'tool' in other) {
      return (
        step.tool === other.tool &&
        step.children.length === other.children.length &&
        step.children.every((child, at) => child === other.children[at])
      )
    }
    return 'thought' in step && 'thought' in other && step.thought === other.thought
  })
}

export const ActivityLine = memo(
  LineView,
  (before, after) => before.id === after.id && sameSteps(before.steps, after.steps),
)
