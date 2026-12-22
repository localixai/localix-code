/**
 * The ACP registry's agents as one list on three shelves, so every one of them is accounted for:
 * those that can be added, in the order the daemon ranks them; those already on the machine; and
 * those a person installs themselves, under one line that says so, each with why in a few words
 * (`registry-words.ts`, the whole of it in the tooltip). A row is what the agent is, two lines at
 * most; how it would be installed is Add's tooltip. A long registry costs nothing until it is
 * looked at: the list is drawn in parts, the next one while the person is still some rows short of
 * the end (an observer on a row, an event; never a timer), so they never see where a part ends.
 * Where it is a region of its own (Settings, `bounded`) it takes a greatest height and scrolls
 * inside it with a pointer, its edges with more past them faded (`.lx-scroll-down`); under a finger
 * the page's own scroll carries it, as a scroll inside a scrolling page would catch the thumb. A
 * new search starts again from its head.
 */
import type { AgentsView, RegistryAgentView } from '@localix-code/contracts'
import { busyWith, installRunning } from '@localix-code/contracts'
import type { ReactNode, RefObject } from 'react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '../controls/button.tsx'
import { HarnessIcon } from '../controls/harness-icon.tsx'
import { useHost } from '../host.tsx'
import { useCoarse } from '../lib/screen.ts'
import { useEdges } from '../lib/use-edges.ts'
import { InstallRow } from './agent-install.tsx'
import { plainWhy, shortWhy } from './registry-words.ts'

/** How many rows each part draws, and how many before its last bring the next one. */
const PART = 24
export const AHEAD = 8

/** A shelf of the list: its agents, and what is said over them. */
export interface Shelf {
  readonly key: 'add' | 'here' | 'own'
  readonly head: string | null
  readonly note: string | null
  readonly agents: readonly RegistryAgentView[]
}

/**
 * The registry's agents on their shelves, an empty one left out; `here` tells one on the machine,
 * `byCommand` whether this device may add one by its command, which the last shelf then points to.
 */
export function shelvesOf(
  shown: readonly RegistryAgentView[],
  here: (agent: RegistryAgentView) => boolean,
  byCommand: boolean,
): readonly Shelf[] {
  const others = shown.filter((agent) => !here(agent))
  const shelves: readonly Shelf[] = [
    {
      key: 'add',
      head: null,
      note: null,
      agents: others.filter((agent) => agent.unavailable === null),
    },
    { key: 'here', head: 'Already Here', note: null, agents: shown.filter(here) },
    {
      key: 'own',
      head: 'Install It Yourself',
      note: `These cannot be installed for you on this computer.${byCommand ? ' Install one there, then add it by its command.' : ''}`,
      agents: others.filter((agent) => agent.unavailable !== null),
    },
  ]
  return shelves.filter((shelf) => shelf.agents.length > 0)
}

/** Add, for an agent that can be: one install runs at a time. */
function AddButton(props: { readonly agent: RegistryAgentView; readonly agents: AgentsView }) {
  const { agent, agents } = props
  const host = useHost()
  return (
    <Button
      aria-label={`Add ${agent.name}`}
      title={agent.install ?? undefined}
      disabled={installRunning(agents) !== null}
      onClick={() => host.post({ type: 'agent.add', id: agent.id, force: false })}
    >
      Add
    </Button>
  )
}

/** What stands at a row's end, by its shelf. */
const ENDS: {
  readonly [K in Shelf['key']]: (agent: RegistryAgentView, agents: AgentsView) => ReactNode
} = {
  add: (agent, agents) => <AddButton agent={agent} agents={agents} />,
  here: () => <span className="lx-agents-here">Added</span>,
  own: () => null,
}

function RegistryRow(props: {
  readonly agent: RegistryAgentView
  readonly agents: AgentsView
  readonly shelf: Shelf['key']
  /** The row watched for the next part. */
  readonly watched: RefObject<HTMLLIElement | null> | null
}) {
  const { agent, agents, shelf } = props
  const why = shelf === 'own' ? agent.unavailable : null
  if (busyWith(agents, agent.id) === 'add')
    return <InstallRow agent={agent} steps={agents.preparing} />
  return (
    <li className="lx-agents-row" ref={props.watched}>
      <HarnessIcon svg={agent.icon} name={agent.name} size={18} />
      <span className="lx-agents-text">
        <span className="lx-agents-name">
          {agent.name}
          <span className="lx-agents-version">{agent.version}</span>
        </span>
        {agent.description ? (
          <span className="lx-agents-about" title={agent.description}>
            {agent.description}
          </span>
        ) : null}
        {why === null ? null : (
          <span className="lx-agents-how" title={plainWhy(why)}>
            {shortWhy(why)}
          </span>
        )}
      </span>
      <span className="lx-agents-actions">{ENDS[shelf](agent, agents)}</span>
    </li>
  )
}

/** How many rows are drawn: a part more each time the row watched comes into sight. */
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
  readonly shelves: readonly Shelf[]
  readonly agents: AgentsView
  /** Its own region of a greatest height with a pointer (Settings); else the place's scroll. */
  readonly bounded: boolean
  /** The search's words: a new search draws from the head again. */
  readonly filter: string
}) {
  const { shelves } = props
  const total = shelves.reduce((sum, shelf) => sum + shelf.agents.length, 0)
  const { drawn, last } = useParts(total, props.filter)
  const box = useRef<HTMLDivElement>(null)
  const edges = useEdges(box, 'y')
  // Under a finger the page's own scroll carries the list: a scroll inside it would catch the
  // thumb that means to move the page.
  const coarse = useCoarse()
  const region = props.bounded && !coarse
  const watched = Math.max(0, drawn - 1 - AHEAD)
  let before = 0
  return (
    <div
      ref={box}
      className={region ? 'lx-agents-registry lx-scroll-down' : 'lx-agents-registry'}
      data-fade-start={edges.start || undefined}
      data-fade-end={edges.end || undefined}
    >
      {shelves.map((shelf) => {
        const from = before
        before += shelf.agents.length
        const rows = shelf.agents.slice(0, Math.max(0, drawn - from))
        if (rows.length === 0) return null
        return (
          <section key={shelf.key} className="lx-agents-shelf" aria-label={shelf.head ?? 'To add'}>
            {shelf.head === null ? null : <h3 className="lx-agents-head">{shelf.head}</h3>}
            {shelf.note === null ? null : <p className="lx-agents-said">{shelf.note}</p>}
            <ul className="lx-agents-list">
              {rows.map((agent, at) => (
                <RegistryRow
                  key={agent.id}
                  agent={agent}
                  agents={props.agents}
                  shelf={shelf.key}
                  watched={from + at === watched ? last : null}
                />
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
