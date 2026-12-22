/**
 * Adding an agent: the host's own way first (`Slots.agentsOffer`, the phone's agents installed on
 * its own server), then how many the ACP registry has and the way to add one by its command (a row
 * that opens its form), then the registry's agents, searched and each added by its button. The
 * list holds every one of them, those already on the machine and those a person installs
 * themselves on shelves of their own (`registry-list.tsx`); an agent is on the machine by its id or
 * its name (one found on PATH has an id of its own). The way by a command is there only where this
 * device may name a program for the machine to run (`AgentRights.command`). Shown in the agents
 * panel and in the model picker's Add tab; whoever shows it asks for the registry (`agents.catalog`).
 */
import type { AgentsView, HarnessView, RegistryAgentView } from '@localix-code/contracts'
import { busyWith } from '@localix-code/contracts'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import { useAgents } from '../agents-context.tsx'
import { Icon } from '../icons/icon.tsx'
import { SkeletonRows } from '../controls/skeleton.tsx'
import { useSlots } from '../slots.tsx'
import { showToast } from '../toast/store.ts'
import { installing } from './agent-install.tsx'
import { Group } from './daemon-rows.tsx'
import { rightsOf } from './harness-acts.tsx'
import { OwnAgent } from './own-agent.tsx'
import type { Shelf } from './registry-list.tsx'
import { RegistryList, shelvesOf } from './registry-list.tsx'
import { SearchField } from '../controls/fields.tsx'

/** Whether a registry agent is on the machine already: added, or there by id or name. */
function onMachine(agent: RegistryAgentView, harnesses: readonly HarnessView[]): boolean {
  if (agent.added) return true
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

/** Says once that the agent being added is here, as its row leaves for the shelf of those that are. */
function useSaidAdded(agents: AgentsView, harnesses: readonly HarnessView[], on: boolean): void {
  const adding = installing(agents, harnesses)
  const last = useRef<RegistryAgentView | null>(null)
  useEffect(() => {
    const done = last.current
    last.current = adding
    if (!on || done === null || adding !== null) return
    if (harnesses.some((harness) => harness.id === done.id)) showToast(`${done.name} added`)
  }, [adding, harnesses, on])
}

/** What each shelf is counted as. */
const COUNTED: { readonly [K in Shelf['key']]: (count: number) => string } = {
  add: (count) => `${count} to add`,
  here: (count) => `${count} already here`,
  own: (count) => `${count} to install yourself`,
}

/** How many agents the registry has in all, and by what can be done with them. */
function countWords(shelves: readonly Shelf[]): string {
  const total = shelves.reduce((sum, shelf) => sum + shelf.agents.length, 0)
  const parts = shelves.map((shelf) => COUNTED[shelf.key](shelf.agents.length)).join(', ')
  return `${total} in all: ${parts}`
}

function Catalog({
  agents,
  harnesses,
  frame,
  bounded,
  query,
  inPlace,
}: {
  readonly agents: AgentsView
  readonly harnesses: readonly HarnessView[]
  readonly frame: Frame
  /** A region of its own of a greatest height (Settings); else the place around it scrolls. */
  readonly bounded: boolean
  /** The words of a field outside it (the model picker's one search); else it has its own. */
  readonly query?: string | undefined
  /** The agents on the machine are not in sight beside it: an install shows and ends here. */
  readonly inPlace: boolean
}) {
  const [own, setFilter] = useState('')
  const filter = query ?? own
  const shown = useMemo(() => {
    const words = filter.trim().toLowerCase()
    return agents.available.filter(
      (agent) =>
        // One being added keeps its row here, with its progress, where the person pressed it; with
        // the machine's agents in sight beside the list, it stands among those alone.
        (inPlace || busyWith(agents, agent.id) !== 'add') &&
        (!words || `${agent.name} ${agent.description ?? ''}`.toLowerCase().includes(words)),
    )
  }, [agents, filter, inPlace])
  useSaidAdded(agents, harnesses, inPlace)
  const may = rightsOf(useAgents().denied ?? [])
  const shelves = useMemo(
    () => shelvesOf(shown, (agent) => onMachine(agent, harnesses), may.command),
    [shown, harnesses, may.command],
  )
  const byCommand = may.command ? <ByCommand agents={agents} harnesses={harnesses} /> : null
  if (agents.catalog === 'loading' || agents.catalog === 'idle') {
    return frame(
      null,
      <div role="status" aria-label="Reading the ACP registry">
        {byCommand}
        <SkeletonRows count={5} />
      </div>,
    )
  }
  if (agents.catalog === 'failed') {
    return frame(
      null,
      <>
        {byCommand}
        <p className="lx-quiet lx-panel-empty">{agents.catalogError ?? 'No registry.'}</p>
      </>,
    )
  }
  return frame(
    query !== undefined ? null : (
      <SearchField query={filter} set={setFilter} label="Search the registry" />
    ),
    <>
      {filter === '' ? (
        <p className="lx-agents-said lx-agents-count">{countWords(shelves)}</p>
      ) : null}
      {filter === '' || shown.length === 0 ? byCommand : null}
      {shown.length === 0 ? (
        <p className="lx-quiet lx-panel-empty">
          {filter
            ? `No agent matches.${may.command ? ' One the registry lacks is added by its command.' : ''}`
            : 'No agent to add.'}
        </p>
      ) : (
        <RegistryList shelves={shelves} agents={agents} bounded={bounded} filter={filter} />
      )}
    </>,
  )
}

/** Adding an agent by its command, the rarest way: one row over the list, its form folded under it. */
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
export function AgentCatalog({
  agents,
  harnesses,
  query,
  manage,
}: Props & {
  readonly query?: string
  /** Beside the heading: the way to the agents already here. */
  readonly manage?: ReactNode
}) {
  const offer = useSlots().agentsOffer
  return (
    <>
      {offer ?? null}
      <div className="lx-agents-top">
        <h2 className="lx-agents-head">Add from the ACP Registry</h2>
        {manage}
      </div>
      <Catalog
        agents={agents}
        harnesses={harnesses}
        frame={FLAT}
        bounded={false}
        query={query}
        inPlace
      />
    </>
  )
}

/** Settings' Agents: the catalog as a group of its own, its search beside the group's title;
 *  `paged` where it is a page of its own (a phone's Add an Agent), which its head names. */
export function RegistryGroup({ agents, harnesses, paged }: Props & { readonly paged: boolean }) {
  const offer = useSlots().agentsOffer
  const frame: Frame = (search, list) => (
    <Group
      head={paged ? undefined : 'Add from the ACP Registry'}
      actions={paged ? undefined : (search ?? undefined)}
    >
      {paged && search !== null ? <div className="lx-agents-find">{search}</div> : null}
      {list}
    </Group>
  )
  return (
    <>
      {offer ?? null}
      <Catalog agents={agents} harnesses={harnesses} frame={frame} bounded inPlace={paged} />
    </>
  )
}
