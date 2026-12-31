/**
 * A chain's steps as its line unfolds them, in the order they came, one hairline running through
 * their glyphs: each call a line that opens its body under its own words, with what can be done with
 * it as glyphs at the line's end (`tool-acts.tsx`), each thought a line that opens its words. A call that failed opens
 * by itself, and so does the only call of a chain. A call that launched a subagent is its card.
 * A chain of one call draws that call's step alone (`ToolStep`), with no chain line around it.
 */
import type { ToolItem } from '@localix-code/contracts'
import { memo } from 'react'

import { Fold } from '../../controls/fold.tsx'
import { Icon } from '../../icons/icon.tsx'
import type { Step } from '../../lib/rows.ts'
import {
  hasDetail,
  KIND_FACES,
  NEEDS_EYES,
  stepState,
  toolSubject,
  toolTitle,
} from '../../lib/tool-face.ts'
import { stepFact } from '../../lib/step-facts.ts'
import { toolFilePath } from '../../lib/tool-input.ts'
import { subjectIsCode } from '../../lib/tool-words.ts'
import { ShimmerText } from '../../motion/shimmer-text.tsx'
import { Markdown } from '../items/markdown.tsx'
import { useSessionScope } from '../session-context.tsx'
import { ToolBody } from '../tools/tool-body.tsx'
import { SubagentCard } from '../subagents/subagent-card.tsx'
import { useSubagents } from '../subagents/subagents-context.tsx'
import { ToolActs } from '../tools/tool-acts.tsx'
import { ToolFace } from '../tools/tool-face.tsx'
import { StepList } from './step-list.tsx'

const NONE: readonly ToolItem[] = []

const nestedSteps = (tools: readonly ToolItem[]) => (
  <StepList
    label="Subagent steps"
    steps={tools.map((tool) => ({ kind: 'tool', tool, children: NONE }))}
    draw={drawStep}
  />
)

export const ToolStep = memo(function ToolStep(props: {
  readonly tool: ToolItem
  readonly nested: readonly ToolItem[]
  /** Opened from the start: the chain's only call. */
  readonly open: boolean
}) {
  const { tool, nested, open } = props
  const scope = useSessionScope()
  const subagent = useSubagents().byId.get(tool.id)
  const state = stepState(tool, scope.asked.has(tool.id))
  const subject = toolSubject(tool, scope.cwd)
  const title = toolTitle(tool, subject)
  const face = (
    <ToolFace
      state={state}
      icon={KIND_FACES[tool.tool].icon}
      title={state === 'working' ? <ShimmerText>{title}</ShimmerText> : title}
      subject={subject}
      file={toolFilePath(tool)}
      code={subjectIsCode(tool)}
      fact={stepFact(tool)}
      repeated={tool.body.some((body) => 'command' in body && body.command === subject)}
    />
  )
  if (subagent) return <SubagentCard subagent={subagent} />
  return (
    <Fold
      className="lx-step"
      summary={face}
      still={!hasDetail(tool) && nested.length === 0}
      initialOpen={open}
      attention={NEEDS_EYES[state]}
      acts={<ToolActs tool={tool} />}
    >
      <ToolBody tool={tool} nested={nested} renderNested={nestedSteps} />
    </Fold>
  )
})

function ThoughtStep({ text }: { readonly text: string }) {
  return (
    <Fold
      className="lx-step lx-step-thought"
      summary={
        <>
          <Icon name="think" className="lx-fold-mark" />
          <span className="lx-tool-title">Thought</span>
        </>
      }
    >
      <div className="lx-thought-body">
        <Markdown text={text.trim()} />
      </div>
    </Fold>
  )
}

const drawn = (step: Step, open: boolean) =>
  'tool' in step ? (
    <ToolStep tool={step.tool} nested={step.children} open={open} />
  ) : (
    <ThoughtStep text={step.thought.markdown} />
  )

const drawStep = (step: Step) => drawn(step, false)
/** The only call of its chain, among thoughts. */
const drawOnly = (step: Step) => drawn(step, true)

export function ActivitySteps({ steps }: { readonly steps: readonly Step[] }) {
  const calls = steps.filter((step) => 'tool' in step).length
  return <StepList label="Steps" steps={steps} draw={calls === 1 ? drawOnly : drawStep} />
}
