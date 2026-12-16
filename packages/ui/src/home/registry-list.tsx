/**
 * The ACP registry's agents as one list: those that can be added first, in the order the daemon
 * ranks them, and those that cannot be installed here after, each saying why in plain words
 * (`registry-words.ts`). A long registry costs nothing until it is looked at: the list is drawn in
 * parts, the next one as the person reaches the last row drawn (an observer on that row, an
 * event; never a timer). Where it is a region of its own (Settings, `bounded`) it takes a greatest
 * height and scrolls inside it with a pointer, its edges with more past them faded (`.lx-scroll-down`);
 * under a finger the page's own scroll carries it, as a scroll inside a scrolling page would
 * catch the thumb. A new search starts again from its head.
 */
import type { AgentsView, RegistryAgentView } from '@localix-code/contracts'
import { installRunning } from '@localix-code/contracts'
import type { RefObject } from 'react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '../controls/button.tsx'
import { HarnessIcon } from '../controls/harness-icon.tsx'
import { useHost } from '../host.tsx'
import { useCoarse } from '../lib/screen.ts'
import { useEdges } from '../lib/use-edges.ts'
import { plainWhy } from './registry-words.ts'

/** How many rows each part draws. */
const PART = 12

function RegistryRow(props: {
  readonly agent: RegistryAgentView
  readonly agents: AgentsView
  /** The last row drawn, watched for the next part. */
  readonly watched: RefObject<HTMLLIElement | null> | null
}) {
  const { agent, agents } = props
  const host = useHost()
  return (
    <li className="lx-agents-row" ref={props.watched}>
      <HarnessIcon svg={agent.icon} name={agent.name} size={18} />
      <span className="lx-agents-text">
        <span className="lx-agents-name">
          {agent.name}
          <span className="lx-agents-version">{agent.version}</span>
        </span>
        {agent.description ? <span className="lx-agents-about">{agent.description}</span> : null}
        <span className="lx-agents-how">
          {agent.unavailable === null ? agent.install : plainWhy(agent.unavailable)}
        </span>
      </span>
      <span className="lx-agents-actions">
        {agent.unavailable ? null : (
          <Button
            aria-label={`Add ${agent.name}`}
            disabled={installRunning(agents) !== null}
            onClick={() => host.post({ type: 'agent.add', id: agent.id, force: false })}
          >
            Add
          </Button>
        )}
      </span>
    </li>
  )
}

/** Those that can be added, in the daemon's order, then those that cannot. */
const inOrder = (shown: readonly RegistryAgentView[]): RegistryAgentView[] => [
  ...shown.filter((agent) => agent.unavailable === null),
  ...shown.filter((agent) => agent.unavailable !== null),
]

/** How many rows are drawn: a part more each time the last one drawn comes into sight. */
function useParts(total: number, from: string) {
  const [drawn, setDrawn] = useState(PART)
  const last = useRef<HTMLLIElement | null>(null)
  useEffect(() => setDrawn(PART), [from])
  const more = drawn < total
  useEffect(() => {
    const row = last.current
    if (!row || !more) return undefined
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setDrawn((now) => now + PART)
    })
    observer.observe(row)
    return () => observer.disconnect()
  }, [more, drawn])
  return { drawn: Math.min(drawn, total), last }
}

export function RegistryList(props: {
  readonly shown: readonly RegistryAgentView[]
  readonly agents: AgentsView
  /** Its own region of a greatest height with a pointer (Settings); else the place's scroll. */
  readonly bounded: boolean
  /** The search's words: a new search draws from the head again. */
  readonly filter: string
}) {
  const ordered = inOrder(props.shown)
  const { drawn, last } = useParts(ordered.length, props.filter)
  const box = useRef<HTMLDivElement>(null)
  const edges = useEdges(box, 'y')
  // Under a finger the page's own scroll carries the list: a scroll inside it would catch the
  // thumb that means to move the page.
  const coarse = useCoarse()
  const region = props.bounded && !coarse
  const rows = ordered.slice(0, drawn)
  return (
    <div
      ref={box}
      className={region ? 'lx-agents-registry lx-scroll-down' : 'lx-agents-registry'}
      data-fade-start={edges.start || undefined}
      data-fade-end={edges.end || undefined}
    >
      <ul className="lx-agents-list">
        {rows.map((agent, at) => (
          <RegistryRow
            key={agent.id}
            agent={agent}
            agents={props.agents}
            watched={at === rows.length - 1 ? last : null}
          />
        ))}
      </ul>
    </div>
  )
}
