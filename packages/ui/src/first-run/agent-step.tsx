/**
 * The step of a start that stands where a new chat would, on every host (TERM-182): a computer that
 * answers and has no agent to take a message is asked for one. The same screens as a phone's own
 * start (`servers/phone-start.tsx`): one is chosen, comes in with its progress, is signed in to, and
 * the new chat is with it. The rest of the registry is a page away. Not Now leaves for the plain new
 * chat, kept by the computer. The agents are the computer's to name (S21).
 */
import type { AgentsView, HarnessId, HarnessView, ViewState } from '@localix-code/contracts'
import { busyWith, installRunning } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { Button } from '../controls/button.tsx'
import { usePageFlag } from '../flags.tsx'
import { RegistryGroup } from '../home/agent-catalog.tsx'
import { Group, Row } from '../controls/setting-rows.tsx'
import { useHost } from '../host.tsx'
import { feelTouch } from '../lib/feel.ts'
import { AgentAccount } from './agent-account.tsx'
import { AgentChoice } from './agent-choice.tsx'
import { AgentComing } from './agent-coming.tsx'
import type { AgentNeed } from './agent-need.ts'
import { agentNeed, FIRST_AGENT_FLAG, readyAgent } from './agent-need.ts'
import { firstRows } from './agent-rows.ts'
import { FirstHint } from './first-parts.tsx'
import { forgetStart, useStartChoice } from './start-choice.ts'
import type { StartAt } from './start-line.ts'
import { startAt, steady } from './start-line.ts'
import { StartScreen } from './start-screen.tsx'

/** The agent a person is having added now; null for none. */
function addingNow(agents: AgentsView): HarnessId | null {
  const running = installRunning(agents)
  return running?.action === 'add' ? running.id : null
}

/** Where the start stands now, and the chosen agent asked for once the computer can bring it. */
export function useStartLine(now: StartAt, wanted: HarnessId | null, add: () => void): StartAt {
  const last = useRef<StartAt | null>(null)
  last.current = steady(last.current, now)
  const asks = now.at === 'coming' && now.asks
  const latest = useRef(add)
  latest.current = add
  useEffect(() => {
    if (asks) latest.current()
  }, [asks, wanted])
  return last.current
}

/** Reads the registry, and again as the network it is on comes back. */
function useCatalog(): () => void {
  const host = useHost()
  const read = useCallback(() => host.post({ type: 'agents.catalog' }), [host])
  useEffect(read, [read])
  useEffect(() => {
    window.addEventListener('online', read)
    return () => window.removeEventListener('online', read)
  }, [read])
  return read
}

/** Every agent of the registry, each added from its own row. */
function AllAgents(props: Offer & { readonly back: () => void }) {
  return (
    <StartScreen at="all" order={1} head={{ back: props.back }} title="All Agents">
      <RegistryGroup agents={props.agents} harnesses={props.harnesses} paged />
    </StartScreen>
  )
}

interface Offer {
  readonly agents: AgentsView
  readonly harnesses: readonly HarnessView[]
}

/** The choice, in a window: the list as the computer tells it, and what it could not tell. */
function Choice(
  props: Offer & {
    readonly chosen: HarnessId | null
    readonly choose: (id: HarnessId) => void
    readonly go: (id: HarnessId) => void
    readonly all: () => void
  },
) {
  const { agents, harnesses } = props
  const later = usePageFlag(FIRST_AGENT_FLAG)
  const read = useCatalog()
  const offline = agents.catalog === 'failed'
  return (
    <AgentChoice
      head={{}}
      lead="It does the work. You can add others later."
      rows={firstRows(agents, harnesses)}
      waits={agents.catalog === 'idle' || agents.catalog === 'loading'}
      chosen={props.chosen}
      choose={props.choose}
      go={(row) => props.go(row.id)}
      note={offline ? <FirstHint status>The other agents need the internet.</FirstHint> : null}
      more={
        agents.catalog === 'ready' || offline ? (
          <div className="lx-dpanel">
            <Group>
              {offline ? (
                <Row name="Look for More Agents" act open={read} />
              ) : (
                <Row name="All Agents" open={props.all} />
              )}
            </Group>
          </div>
        ) : null
      }
      other={
        <Button block onClick={() => later.set(true)}>
          Not Now
        </Button>
      }
    />
  )
}

/** The agent the start goes on with, the one lit in the list, and how each is changed. */
function useWanted({ agents, harnesses }: Offer) {
  const here = (id: HarnessId): boolean => harnesses.some((each) => each.id === id)
  const [{ chosen, wanted: kept }, keep] = useStartChoice(
    (id) => here(id) || busyWith(agents, id) !== null || agents.failed?.id === id,
  )
  // One already on its way here, asked for from another device or before a reload, is followed.
  const [followed, follow] = useState(() => addingNow(agents))
  const was = useRef<HarnessId | null>(null)
  // One that was here and is taken off the computer is no longer the one chosen.
  const named = kept ?? followed
  const gone = named !== null && was.current === named && !here(named)
  const wanted = gone ? null : named
  const want = (id: HarnessId | null): void => {
    follow(null)
    keep({ wanted: id })
  }
  useEffect(() => {
    if (gone) want(null)
    was.current = wanted !== null && here(wanted) ? wanted : null
  })
  return { chosen, wanted, want, choose: (id: HarnessId) => keep({ chosen: id }) }
}

function AgentStep({ agents, harnesses, state }: Offer & { readonly state: ViewState }) {
  const host = useHost()
  const { chosen, wanted, want, choose } = useWanted({ agents, harnesses })
  const [all, showAll] = useState(false)
  const row = firstRows(agents, harnesses).find((each) => each.id === wanted)
  const listed = agents.available.find((each) => each.id === wanted)
  const name = row?.name ?? listed?.name ?? 'the Agent'
  const icon = row?.icon ?? listed?.icon ?? null
  const add = (): void => {
    if (wanted !== null) host.post({ type: 'agent.add', id: wanted, force: false })
  }
  const now = startAt({ wanted, name, carried: false, ahead: null, view: state })
  const at = useStartLine(now, wanted, add)
  // One added from the whole list is the one chosen: the rows behind it give way to its progress.
  const adding = addingNow(agents)
  useEffect(() => {
    if (adding === null) return
    want(adding)
    showAll(false)
  }, [adding])
  const head = { back: () => want(null) }
  if (all) return <AllAgents agents={agents} harnesses={harnesses} back={() => showAll(false)} />
  if (at.at === 'coming')
    return <AgentComing head={head} name={name} icon={icon} coming={at} again={add} />
  if (at.at === 'missing' || at.at === 'account')
    return (
      <AgentAccount
        key={at.harness.id}
        head={head}
        lacks={at.at}
        harness={at.harness}
        name={name}
        icon={icon}
      />
    )
  return (
    <Choice
      agents={agents}
      harnesses={harnesses}
      chosen={chosen}
      choose={choose}
      go={want}
      all={() => showAll(true)}
    />
  )
}

/** The step stands from the moment there is no agent to the moment there is one: what is not known
 *  between (an install under way, one just added not asked yet) leaves it as it is. */
const stands = (need: AgentNeed, stood: boolean): boolean =>
  need === 'choose' || (need === 'unsure' && stood)

/** What stands where a new chat would: nothing of the step's, a wait for whether there is an agent,
 *  or the step. */
export type AgentStand =
  | { readonly at: 'none' }
  | { readonly at: 'wait' }
  | { readonly at: 'step'; readonly step: ReactNode }

/**
 * The step where a new chat would be, while the computer has no agent to take a message. As it ends
 * with one, the new chat is with that agent.
 */
export function useAgentStep(state: ViewState): AgentStand {
  const host = useHost()
  const need = agentNeed(state)
  const stood = useRef(false)
  const now = stands(need, stood.current)
  const ready = readyAgent(state)
  const known = ready !== null && (state.agents.signedIn[ready] ?? 'unknown') !== 'unknown'
  useEffect(() => {
    const ended = stood.current && !now
    stood.current = now
    if (!ended || ready === null) return
    // One that cannot say how it stands may yet say it is signed out: then the start goes on with it.
    if (known) forgetStart(host)
    feelTouch('success')
    host.post({ type: 'draft.agent', id: ready })
  }, [now, ready, known, host])
  if (now) {
    const { agents, connection } = state
    const step = <AgentStep agents={agents} harnesses={connection.harnesses} state={state} />
    return { at: 'step', step }
  }
  return { at: need === 'unsure' ? 'wait' : 'none' }
}
