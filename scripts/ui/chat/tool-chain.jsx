//! A tool chain names the current call, then settles to a summary without replacing its trigger.
import React, { memo, useState } from 'react'
import { Disclosure, Shimmer } from '../shared/motion'
import { callFace, chainFace, toolState } from './activity'
import { Icon } from './primitives'
import { hasToolBody, ToolBody } from './tool-content'

const states = {
  working: ['Running', null], waiting: ['Waiting for permission', 'shield'],
  done: ['Completed', null], failed: ['Failed', 'cross'], stopped: ['Stopped', 'stop'],
}

// One disclosure row for thoughts and tools: the chevron leads (an empty slot of its size on a row
// that holds nothing more), then the mark, the name, what it is about and its time.
function ToolFace({ face, title, foldable }) {
  const [label, mark] = states[face.state]
  return <>
    {foldable ? <Icon name="right" className="chev" /> : <span className="chev" aria-hidden="true" />}
    <span className={`mark tool-mark ${face.state}`} title={label}>
      {face.state === 'working' ? <span className="spin" /> : <Icon name={mark || face.icon} />}
      <span className="lx-screen-reader">{label}: </span>
    </span>
    <span className="what">{title ?? face.title}</span>
    {face.subject && face.subject !== face.title &&
      <span className="about" title={face.subject}>{face.subject.split('\n')[0]}</span>}
    {face.elapsed >= 200 && <span className="time">{(face.elapsed / 1000).toFixed(1)}s</span>}
  </>
}

const ToolStep = memo(function ToolStep({ tool, running, askedIds }) {
  const base = callFace(tool)
  const state = toolState(tool, running, askedIds.has(tool.id))
  const face = { ...base, state, elapsed: tool.took }
  if (!hasToolBody(tool, face.subject)) return <div className="tool-face"><ToolFace face={face} /></div>
  return <Disclosure className="tool-row" attention={state === 'failed'} defer
    summary={<ToolFace face={face} foldable />}>
    <ToolBody tool={tool} subject={face.subject} />
  </Disclosure>
})

function Steps({ steps, running, askedIds }) {
  const [all, showAll] = useState(false)
  const hidden = all ? 0 : Math.max(0, steps.length - 8)
  return <>
    {hidden > 0 && <button type="button" className="btn plain chain-more" onClick={() => showAll(true)}>
      Show {hidden} earlier {hidden === 1 ? 'step' : 'steps'}
    </button>}
    <ol className="chain-steps" aria-label="Activity steps">
      {steps.slice(hidden).map((step) => <li key={step.id}>
        {step.kind === 'tool' ? <ToolStep tool={step.tool} running={running} askedIds={askedIds} /> :
          <Disclosure className="chain-thought" defer summary={<><Icon name="right" className="chev" />
            <span className="mark"><Icon name="tool" /></span><span className="what">Thought</span></>}>
            <p className="tool-thought">{step.text.trim()}</p>
          </Disclosure>}
      </li>)}
    </ol>
  </>
}

export const ToolChain = memo(function ToolChain({ steps, running, latest, askedIds, holdPlace }) {
  const face = chainFace(steps, running, latest, askedIds)
  const single = steps.length === 1 && steps[0].tool
  const foldable = !single || hasToolBody(single, face.subject)
  const title = face.live ? <Shimmer key={face.title}>{face.title}</Shimmer> : face.title
  const summary = <ToolFace face={face} title={title} foldable={foldable} />
  if (!foldable) return <div className="tool tool-face">{summary}</div>
  return <Disclosure className="tool tool-chain" summary={summary} defer
    attention={face.state === 'failed'} onToggle={holdPlace}>
    {single ? <ToolBody tool={single} subject={face.subject} /> :
      <Steps steps={steps} running={running} askedIds={askedIds} />}
  </Disclosure>
})
