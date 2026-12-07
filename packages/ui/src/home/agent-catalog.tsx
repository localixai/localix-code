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

import { Button } from '../controls/button.tsx'
import { HarnessIcon } from '../controls/harness-icon.tsx'
import { useHost } from '../host.tsx'
import { Icon } from '../icons/icon.tsx'
import { ShimmerText } from '../motion/shimmer-text.tsx'
import { useSlots } from '../slots.tsx'
import { OwnAgent } from './own-agent.tsx'

function RegistryRow({ agent, agents }: { agent: RegistryAgentView; agents: AgentsView }) {
  const host = useHost()
  return (
    <li className="lx-agents-row">
      <HarnessIcon svg={agent.icon} name={agent.name} size={16} />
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

function Catalog({
  agents,
  harnesses,
}: {
  readonly agents: AgentsView
  readonly harnesses: readonly HarnessView[]
}) {
  const [filter, setFilter] = useState('')
  const shown = useMemo(() => {
    const words = filter.trim().toLowerCase()
    return agents.available.filter(
      (agent) =>
        !onMachine(agent, agents, harnesses) &&
        (!words || `${agent.name} ${agent.description ?? ''}`.toLowerCase().includes(words)),
    )
  }, [agents, harnesses, filter])
  if (agents.catalog === 'loading' || agents.catalog === 'idle') {
    return <ShimmerText className="lx-quiet lx-panel-empty">Reading the ACP registry</ShimmerText>
  }
  if (agents.catalog === 'failed') {
    return <p className="lx-quiet lx-panel-empty">{agents.catalogError ?? 'No registry.'}</p>
  }
  return (
    <>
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
      {shown.length === 0 ? (
        <p className="lx-quiet lx-panel-empty">
          {filter ? 'No agent matches.' : 'Every agent of the registry is added.'}
        </p>
      ) : (
        <ul className="lx-agents-list">
          {shown.map((agent) => (
            <RegistryRow key={agent.id} agent={agent} agents={agents} />
          ))}
        </ul>
      )}
    </>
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

export function AgentCatalog({ agents, harnesses }: Props) {
  const offer = useSlots().agentsOffer
  return (
    <>
      {offer ?? null}
      <h2 className="lx-agents-head">Add from the ACP registry</h2>
      <Catalog agents={agents} harnesses={harnesses} />
      <ByCommand agents={agents} harnesses={harnesses} />
    </>
  )
}
