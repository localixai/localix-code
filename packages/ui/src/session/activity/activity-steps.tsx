/**
 * A chain's steps as its line unfolds them, in the order they came on one rail: each call
 * a line that opens its body (code highlighted with its line numbers, a diff with Open diff and
 * Undo, a terminal's output), each thought a line that opens its words. A call that failed opens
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
  toolElapsed,
  toolSubject,
  toolTitle,
} from '../../lib/tool-face.ts'
import { toolFilePath } from '../../lib/tool-input.ts'
import { Markdown } from '../items/markdown.tsx'
import { useSessionScope } from '../session-context.tsx'
import { ToolBody } from '../tools/tool-body.tsx'
import { SubagentCard } from '../subagents/subagent-card.tsx'
import { useSubagents } from '../subagents/subagents-context.tsx'
import { ToolFace } from '../tools/tool-face.tsx'

function nestedSteps(tools: readonly ToolItem[]) {
  return (
    <ol className="lx-steps lx-steps-nested" aria-label="Subagent steps">
      {tools.map((tool) => (
        <li key={tool.id}>
          <ToolStep tool={tool} nested={[]} open={false} />
        </li>
      ))}
    </ol>
  )
}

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
  const face = (
    <ToolFace
      state={state}
      icon={KIND_FACES[tool.tool].icon}
      title={toolTitle(tool, subject)}
      subject={subject}
      file={toolFilePath(tool)}
      elapsed={toolElapsed(tool)}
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

export function ActivitySteps({ steps }: { readonly steps: readonly Step[] }) {
  const calls = steps.filter((step) => 'tool' in step).length
  return (
    <ol className="lx-steps lx-activity-steps" aria-label="Steps">
      {steps.map((step) => (
        <li key={'tool' in step ? step.tool.id : step.thought.id}>
          {'tool' in step ? (
            <ToolStep tool={step.tool} nested={step.children} open={calls === 1} />
          ) : (
            <ThoughtStep text={step.thought.markdown} />
          )}
        </li>
      ))}
    </ol>
  )
}
