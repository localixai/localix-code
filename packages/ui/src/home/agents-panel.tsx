/**
 * The agents panel, over the screen: the harnesses the daemon knows, each signed in or out by its
 * own ways and, when it was added from the ACP registry or by its command, removed; then a form
 * that adds an agent by its command, and the registry's agents, each added by its button. Opening
 * it asks the daemon for the registry's list and each signing harness's state; what is being
 * done, the daemon's steps and what went wrong are said in it.
 * Harnesses are opaque data: nothing branches on one (S21).
 */
import type {
  AgentsView,
  HarnessId,
  HarnessView,
  PrepStep,
  PrepState,
  RegistryAgentView,
  SignInKind,
  SignInState,
  ViewState,
} from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useEffect, useMemo, useState } from 'react'

import { Button, IconButton } from '../controls/button.tsx'
import { HarnessIcon } from '../controls/harness-icon.tsx'
import { Icon } from '../icons/icon.tsx'
import { useHost } from '../host.tsx'
import { ShimmerText } from '../motion/shimmer-text.tsx'
import { OwnAgent } from './own-agent.tsx'

const SIGNED_WORDS: Readonly<Record<SignInState, string | null>> = {
  authenticated: 'Signed in',
  unauthenticated: 'Not signed in',
  not_required: null,
  unknown: null,
}

/** The ways a panel can start: the harness signs in itself; a terminal's or another is not ours. */
const ASKS_ITSELF: { readonly [K in SignInKind]: boolean } = {
  agent: true,
  terminal: false,
  other: false,
}

/** A harness state not worth saying beside its name. */
const QUIET_STATES: ReadonlySet<string> = new Set(['ready'])

const BUSY_WORDS = {
  add: 'Installing…',
  remove: 'Removing…',
  signin: 'Signing in…',
  signout: 'Signing out…',
} as const

function busyFor(agents: AgentsView, id: HarnessId): string | null {
  return agents.busy?.id === id ? BUSY_WORDS[agents.busy.action] : null
}

function HarnessRow({ harness, agents }: { harness: HarnessView; agents: AgentsView }) {
  const host = useHost()
  const busy = busyFor(agents, harness.id)
  const locked = agents.busy !== null
  const signed = agents.signedIn[harness.id] ?? 'unknown'
  const ways = harness.signIn.filter((way) => ASKS_ITSELF[way.kind])
  const accounts = agents.accounts[harness.id] ?? []
  const account = accounts.find((each) => each.active) ?? accounts[0]
  // Signed in with a known account, its plan and email say more than "Signed in".
  const sign = account ? [account.label, account.email].filter(Boolean).join(' · ') : null
  const said = [
    QUIET_STATES.has(harness.state) ? null : harness.state,
    sign ?? SIGNED_WORDS[signed],
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <li className="lx-agents-row">
      <HarnessIcon svg={harness.icon} name={harness.name} size={16} />
      <span className="lx-agents-text">
        <span className="lx-agents-name">{harness.name}</span>
        {busy ? (
          <ShimmerText className="lx-agents-said">{busy}</ShimmerText>
        ) : said ? (
          <span className="lx-agents-said">{said}</span>
        ) : null}
      </span>
      <span className="lx-agents-actions">
        {signed === 'authenticated' ? (
          <Button
            aria-label={`Sign out of ${harness.name}`}
            disabled={locked}
            onClick={() => host.post({ type: 'agent.signout', id: harness.id })}
          >
            Sign Out
          </Button>
        ) : (
          ways.map((way) => (
            <Button
              key={way.id}
              aria-label={
                ways.length > 1
                  ? `Sign in to ${harness.name} with ${way.name}`
                  : `Sign in to ${harness.name}`
              }
              title={way.description ?? way.name}
              disabled={locked}
              onClick={() => host.post({ type: 'agent.signin', id: harness.id, method: way.id })}
            >
              {ways.length > 1 ? way.name : 'Sign In'}
            </Button>
          ))
        )}
        {harness.removable ? (
          <IconButton
            icon="trash"
            size="sm"
            label={`Remove ${harness.name}`}
            disabled={locked}
            onClick={() => host.post({ type: 'agent.remove', id: harness.id })}
          />
        ) : null}
      </span>
    </li>
  )
}

function RegistryRow({ agent, agents }: { agent: RegistryAgentView; agents: AgentsView }) {
  const host = useHost()
  const busy = busyFor(agents, agent.id)
  return (
    <li className="lx-agents-row">
      <HarnessIcon svg={agent.icon} name={agent.name} size={16} />
      <span className="lx-agents-text">
        <span className="lx-agents-name">
          {agent.name}
          <span className="lx-agents-version">{agent.version}</span>
        </span>
        {agent.description ? <span className="lx-agents-about">{agent.description}</span> : null}
        {busy ? (
          <ShimmerText className="lx-agents-said">{busy}</ShimmerText>
        ) : (
          <span className="lx-agents-how">{agent.unavailable ?? agent.install}</span>
        )}
      </span>
      <span className="lx-agents-actions">
        {agent.unavailable ? null : (
          <Button
            aria-label={`Add ${agent.name}`}
            disabled={agents.busy !== null}
            onClick={() => host.post({ type: 'agent.add', id: agent.id, force: false })}
          >
            Add
          </Button>
        )}
      </span>
    </li>
  )
}

const STEP_WORDS: Readonly<Record<string, string>> = {
  registry: 'Reading the ACP registry',
  runtime: 'Getting Node.js',
}

function stepWords(step: PrepStep): string {
  const what = [step.name ?? step.harness, step.version].filter(Boolean).join(' ')
  return STEP_WORDS[step.kind] ?? (what ? `Installing ${what}` : step.kind)
}

/** How a step reads in each state: running shimmers, failed says why in the error tone. */
const STEP_LOOKS: { readonly [S in PrepState]: (step: PrepStep) => ReactNode } = {
  waiting: stepWords,
  running: (step) => <ShimmerText>{stepWords(step)}</ShimmerText>,
  done: stepWords,
  failed: (step) => (
    <span className="lx-agents-failed">
      {stepWords(step)}: {step.error ?? 'failed'}
    </span>
  ),
}

/** The daemon's steps while it makes harnesses ready, and a failed one kept once all ended. */
function Steps({ steps }: { readonly steps: readonly PrepStep[] }) {
  if (steps.length === 0) return null
  return (
    <ul className="lx-agents-steps" aria-live="polite">
      {steps.map((step, index) => (
        <li key={`${step.kind}-${step.harness ?? index}`} className="lx-agents-said">
          {STEP_LOOKS[step.state](step)}
        </li>
      ))}
    </ul>
  )
}

function Catalog({ agents }: { readonly agents: AgentsView }) {
  const [filter, setFilter] = useState('')
  const shown = useMemo(() => {
    const words = filter.trim().toLowerCase()
    return agents.available.filter(
      (agent) =>
        !agent.added &&
        (!words || `${agent.name} ${agent.description ?? ''}`.toLowerCase().includes(words)),
    )
  }, [agents.available, filter])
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

export function AgentsPanel({ state }: { readonly state: ViewState }) {
  const host = useHost()
  const { agents } = state
  const { harnesses } = state.connection
  useEffect(() => {
    host.post({ type: 'agents.catalog' })
  }, [host])
  return (
    <div className="lx-agents">
      {agents.failed ? (
        <p className="lx-agents-failed" role="alert">
          {agents.failed.message}
        </p>
      ) : null}
      {agents.notes.map((note) => (
        <p key={note} className="lx-agents-said">
          {note}
        </p>
      ))}
      <Steps steps={agents.preparing} />
      <h2 className="lx-agents-head">On this machine</h2>
      {harnesses.length === 0 ? (
        <p className="lx-quiet lx-panel-empty">No agent yet.</p>
      ) : (
        <ul className="lx-agents-list">
          {harnesses.map((harness) => (
            <HarnessRow key={harness.id} harness={harness} agents={agents} />
          ))}
        </ul>
      )}
      <h2 className="lx-agents-head">Add by command</h2>
      <OwnAgent agents={agents} harnesses={harnesses} />
      <h2 className="lx-agents-head">Add from the ACP registry</h2>
      <Catalog agents={agents} />
    </div>
  )
}
