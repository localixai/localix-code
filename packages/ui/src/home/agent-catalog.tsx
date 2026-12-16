/**
 * Adding an agent: the host's own way first (`Slots.agentsOffer`, the phone's agents installed on
 * its own server), then the ACP registry's agents, searched and each added by its button, and,
 * folded at the end, a form that adds one by its command. The registry offers none already on the
 * machine, by its id or its name (one found on PATH has an id of its own). Shown in the agents
 * panel and in the model picker's Add tab; whoever shows it asks for the registry (`agents.catalog`).
 */
import type { AgentsView, HarnessView, RegistryAgentView } from '@localix-code/contracts'
import { busyWith, installRunning } from '@localix-code/contracts'
import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'

import { Button } from '../controls/button.tsx'
import { HarnessIcon } from '../controls/harness-icon.tsx'
import { useHost } from '../host.tsx'
import { Icon } from '../icons/icon.tsx'
import { ShimmerText } from '../motion/shimmer-text.tsx'
import { useSlots } from '../slots.tsx'
import { Group } from './daemon-rows.tsx'
import { OwnAgent } from './own-agent.tsx'

function RegistryRow({ agent, agents }: { agent: RegistryAgentView; agents: AgentsView }) {
  const host = useHost()
  return (
    <li className="lx-agents-row">
      <HarnessIcon svg={agent.icon} name={agent.name} size={18} />
      <span className="lx-agents-text">
        <span className="lx-agents-name">
          {agent.name}
          <span className="lx-agents-version">{agent.version}</span>
        </span>
        {agent.description ? <span className="lx-agents-about">{agent.description}</span> : null}
        <span className="lx-agents-how">{agent.unavailable ?? agent.install}</span>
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

/** Whether a registry agent is on the machine already: added, being added, or there by id or name. */
function onMachine(
  agent: RegistryAgentView,
  agents: AgentsView,
  harnesses: readonly HarnessView[],
): boolean {
  if (agent.added || busyWith(agents, agent.id) !== null) return true
  const name = agent.name.trim().toLowerCase()
  return harnesses.some(
    (harness) => harness.id === agent.id || harness.name.trim().toLowerCase() === name,
  )
}

/** How the catalog's search and its list are laid: one after the other, or a group's. */
type Frame = (search: ReactNode, list: ReactNode) => ReactNode

const FLAT: Frame = (search, list) => (
  <>
    {search}
    {list}
  </>
)

function Catalog({
  agents,
  harnesses,
  frame,
  query,
}: {
  readonly agents: AgentsView
  readonly harnesses: readonly HarnessView[]
  readonly frame: Frame
  /** The words of a field outside it (the model picker's one search); else it has its own. */
  readonly query?: string | undefined
}) {
  const [own, setFilter] = useState('')
  const filter = query ?? own
  const shown = useMemo(() => {
    const words = filter.trim().toLowerCase()
    return agents.available.filter(
      (agent) =>
        !onMachine(agent, agents, harnesses) &&
        (!words || `${agent.name} ${agent.description ?? ''}`.toLowerCase().includes(words)),
    )
  }, [agents, harnesses, filter])
  if (agents.catalog === 'loading' || agents.catalog === 'idle') {
    return frame(
      null,
      <ShimmerText className="lx-quiet lx-panel-empty">Reading the ACP registry</ShimmerText>,
    )
  }
  if (agents.catalog === 'failed') {
    return frame(
      null,
      <p className="lx-quiet lx-panel-empty">{agents.catalogError ?? 'No registry.'}</p>,
    )
  }
  return frame(
    query !== undefined ? null : (
      <label className="lx-search">
        <Icon name="search" />
        <input
          type="search"
          value={filter}
          placeholder="Search the registry"
          aria-label="Search the registry"
          spellCheck={false}
          onChange={(event) => setFilter(event.target.value)}
          onKeyDown={(event) => (event.key === 'Escape' && filter ? setFilter('') : undefined)}
        />
      </label>
    ),
    shown.length === 0 ? (
      <p className="lx-quiet lx-panel-empty">
        {filter ? 'No agent matches.' : 'Every agent of the registry is added.'}
      </p>
    ) : (
      <ul className="lx-agents-list">
        {shown.map((agent) => (
          <RegistryRow key={agent.id} agent={agent} agents={agents} />
        ))}
      </ul>
    ),
  )
}

/** Adding an agent by its command, the rarest way: folded under one row until asked for. */
function ByCommand({
  agents,
  harnesses,
}: {
  readonly agents: AgentsView
  readonly harnesses: readonly HarnessView[]
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className="lx-agents-more"
        aria-label="Add by command"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon name={open ? 'chevron-down' : 'chevron-right'} size={12} />
        Add by command
      </button>
      {open ? <OwnAgent agents={agents} harnesses={harnesses} /> : null}
    </>
  )
}

interface Props {
  readonly agents: AgentsView
  readonly harnesses: readonly HarnessView[]
}

/** The model picker's Add tab: the catalog under a quiet heading, as the pane's other parts,
 *  found by the picker's own field (`query`), so the sheet has one search. */
export function AgentCatalog({ agents, harnesses, query }: Props & { readonly query?: string }) {
  const offer = useSlots().agentsOffer
  return (
    <>
      {offer ?? null}
      <h2 className="lx-agents-head">Add from the ACP Registry</h2>
      <Catalog agents={agents} harnesses={harnesses} frame={FLAT} query={query} />
      <ByCommand agents={agents} harnesses={harnesses} />
    </>
  )
}

/** Settings' Agents: the catalog as a group of its own, its search beside the group's title. */
export function RegistryGroup({ agents, harnesses }: Props) {
  const offer = useSlots().agentsOffer
  const frame: Frame = (search, list) => (
    <Group head="Add from the ACP Registry" actions={search ?? undefined}>
      {list}
      <ByCommand agents={agents} harnesses={harnesses} />
    </Group>
  )
  return (
    <>
      {offer ?? null}
      <Catalog agents={agents} harnesses={harnesses} frame={frame} />
    </>
  )
}
