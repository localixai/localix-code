//! A tool chain names the current call, then settles to a summary without replacing its trigger.
import React, { memo, useContext, useRef, useState, type ReactNode } from 'react'
import { BlurWords, Disclosure, Shimmer } from '../shared/motion'
import { callFace, chainFace, toolState, type ChainFace, type ToolState } from './activity'
import { PathChip } from './path-link'
import { SubagentRow, Subagents } from './subagent-view'
import { Icon } from './primitives'
import { hasToolBody, terminalOf, Terminals, ToolBody } from './tool-content'
import { exitWords, useTerminal } from './code-view'
import type { Entry, Tool } from './transcript'

const states: Readonly<Record<ToolState, readonly [label: string, mark: string | null]>> = {
  working: ['Running', null], waiting: ['Waiting for permission', 'shield'],
  done: ['Completed', null], failed: ['Failed', 'cross'], stopped: ['Stopped', 'stop'],
}

// One disclosure row for thoughts and tools: the mark leads (its kind's glyph; a shield, a cross
// or a stop for a wait, a failure, a stop), then the name, what it is about, its count and time,
// and last the chevron of a row that opens (shown while pointed at or open). A call at work says so
// by a band of light over its name, nothing turning.
/** A row's face: a chain's, or one call's with how it stands, how long it took and how it ended. */
type Face = Pick<ChainFace, 'title' | 'subject' | 'file' | 'icon' | 'state'> & {
  readonly elapsed?: number | undefined
  readonly live?: boolean
  readonly progress?: string | null
  readonly failed?: number
  readonly exit?: string | null
}

interface ToolFaceProps {
  readonly face: Face
  /** Words in place of the face's title (the summary rising out of a blur). */
  readonly title?: ReactNode
  readonly foldable?: boolean
}

function ToolFace({ face, title, foldable }: ToolFaceProps) {
  const [label, mark] = states[face.state]
  const name = title ?? face.title
  return <>
    <span className={`mark tool-mark ${face.state}`} title={label}>
      <Icon name={mark || face.icon} />
      <span className="lx-screen-reader">{label}: </span>
    </span>
    {/* A new call or the summary takes the place of the last: keyed, it comes in softly. */}
    <span className="face-words" key={`${face.title}|${face.file || face.subject}`}>
      <span className="what">{face.state === 'working' ? <Shimmer key={face.title}>{name}</Shimmer> : name}</span>
      {face.file ? <PathChip path={face.file} /> : face.subject && face.subject !== face.title &&
        <span className="about" title={face.subject}>
          {face.subject.split('\n')[0]}</span>}
    </span>
    {face.progress && <span className="count" aria-label={`${face.progress} steps done`}>{face.progress}</span>}
    {!face.live && face.failed !== undefined && face.failed > 0 && <span className="failed-count">{face.failed} failed</span>}
    {face.exit && <span className="exit" title="The command's exit code">{face.exit}</span>}
    {face.elapsed !== undefined && face.elapsed >= 200 && <span className="time">{(face.elapsed / 1000).toFixed(1)}s</span>}
    {foldable && <Icon name="right" className="chev" />}
  </>
}

interface StepProps {
  readonly tool: Tool
  readonly running: boolean
  readonly askedIds: ReadonlySet<string>
  readonly open: boolean
}

const ToolStep = memo(function ToolStep({ tool, running, askedIds, open }: StepProps) {
  const { subs } = useContext(Subagents)
  const terminal = useTerminal(useContext(Terminals), terminalOf(tool))
  if (subs[tool.id]) return <SubagentRow id={tool.id} />
  const base = callFace(tool)
  const state = toolState(tool, running, askedIds.has(tool.id))
  const face: Face = { ...base, state, elapsed: tool.took, exit: exitWords(terminal?.exit) }
  if (!hasToolBody(tool)) return <div className="tool-face"><ToolFace face={face} /></div>
  return <Disclosure className="tool-row" attention={state === 'failed'} initial={open} defer
    summary={<ToolFace face={face} foldable />}>
    <ToolBody tool={tool} />
  </Disclosure>
})

interface StepsProps {
  readonly steps: readonly Entry[]
  readonly running: boolean
  readonly askedIds: ReadonlySet<string>
  /** Every step shown at once, none folded under Show Earlier. */
  readonly whole?: boolean
}

export function Steps({ steps, running, askedIds, whole = false }: StepsProps) {
  const [all, showAll] = useState(whole)
  const hidden = all ? 0 : Math.max(0, steps.length - 8)
  // A chain of one call opens on it: there is nothing else to choose.
  const only = steps.filter((step) => step.kind === 'tool').length === 1
  return <>
    {hidden > 0 && <button type="button" className="btn plain chain-more" onClick={() => showAll(true)}>
      Show {hidden} earlier {hidden === 1 ? 'step' : 'steps'}
    </button>}
    <ol className="chain-steps" aria-label="Activity steps">
      {steps.slice(hidden).map((step) => <li key={step.id}>
        {step.kind === 'tool' ? <ToolStep tool={step.tool} running={running} askedIds={askedIds} open={only} /> :
          <Disclosure className="chain-thought" defer summary={<>
            <span className="mark"><Icon name="chat" /></span><span className="what">Thought</span>
            <Icon name="right" className="chev" /></>}>
            <p className="tool-thought">{'text' in step ? step.text.trim() : ''}</p>
          </Disclosure>}
      </li>)}
    </ol>
  </>
}

/** A run of calls as one line, as a chain is drawn everywhere: what is at work now, or the
 *  summary; a press opens its steps in the Activity view in place of the chat (none of their
 *  bodies is drawn here). A lone call with nothing to show is the line alone; a lone call that
 *  launched a subagent is that subagent's row. */
interface ChainProps {
  readonly id: Entry['id']
  readonly steps: readonly Entry[]
  readonly running: boolean
  readonly latest: boolean
  readonly askedIds: ReadonlySet<string>
}

export const ToolChain = memo(function ToolChain({ id, steps, running, latest, askedIds }: ChainProps) {
  const { subs, openActivity } = useContext(Subagents)
  const face = chainFace(steps, running, latest, askedIds)
  // Settled after it was seen at work, its summary rises into the call's place out of a blur.
  const wasLive = useRef(face.live)
  if (face.live) wasLive.current = true
  const title = face.live ? undefined : <BlurWords key={face.title} text={face.title} play={wasLive.current} />
  const first = steps[0]
  const single = steps.length === 1 && first?.kind === 'tool' ? first.tool : null
  if (single && subs[single.id]) return <div className="tool"><SubagentRow id={single.id} /></div>
  const opens = !single || hasToolBody(single)
  if (!opens || !openActivity) return <div className="tool tool-face"><ToolFace face={face} title={title} /></div>
  return <div className="tool">
    <button type="button" className="tool-line" data-state={face.state} aria-haspopup="dialog"
      onClick={() => openActivity(id)}>
      <ToolFace face={face} title={title} foldable />
      <span className="lx-screen-reader">, show activity</span>
    </button>
  </div>
})
