/**
 * The agents panel, over the screen: the harnesses the daemon knows, each signed in or out by its
 * own ways and, when it was added from the ACP registry or by its command, removed; then the
 * host's own way of adding agents (`Slots.agentsOffer`, the phone's), the registry's agents, each
 * added by its button, and, folded at the end, a form that adds one by its command. Opening
 * it asks the daemon for the registry's list and each signing harness's state; what is being
 * done, the daemon's steps and what went wrong are said in it. An agent being added is among
 * those on the machine at once, with its progress; the registry offers none already there, by
 * its id or its name (one found on PATH has an id of its own).
 * Harnesses are opaque data: nothing branches on one (S21).
 */
import type {
  AgentsView,
  HarnessId,
  HarnessView,
  PrepStep,
  PrepState,
  RegistryAgentView,
  SignInState,
  ViewState,
} from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useEffect, useMemo, useState } from 'react'

import { Button, IconButton } from '../controls/button.tsx'
import { Dialog } from '../controls/dialog.tsx'
import { HarnessIcon } from '../controls/harness-icon.tsx'
import { Icon } from '../icons/icon.tsx'
import { useHost } from '../host.tsx'
import { useSlots } from '../slots.tsx'
import { ShimmerText } from '../motion/shimmer-text.tsx'
import { InstallRow, installing } from './agent-install.tsx'
import { OwnAgent } from './own-agent.tsx'
import { HarnessSignIn } from './harness-sign-in.tsx'
import { SignInAsk } from './sign-in-ask.tsx'

const SIGNED_WORDS: Readonly<Record<SignInState, string | null>> = {
  authenticated: 'Signed in',
  unauthenticated: 'Not signed in',
  not_required: null,
  unknown: null,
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
  const asking = agents.asking?.id === harness.id ? agents.asking.ask : null
  const accounts = agents.accounts[harness.id] ?? []
  const [removing, setRemoving] = useState(false)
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
        <HarnessSignIn harness={harness} agents={agents} />
        {harness.removable ? (
          <IconButton
            icon="trash"
            size="sm"
            label={`Remove ${harness.name}`}
            disabled={locked}
            onClick={() => setRemoving(true)}
          />
        ) : null}
        <Dialog
          open={removing}
          tone="danger"
          icon="trash"
          title={`Remove ${harness.name}?`}
          detail="Its install leaves this machine. Its chats stay; adding it again brings it back."
          yes="Remove"
          onYes={() => {
            setRemoving(false)
            host.post({ type: 'agent.remove', id: harness.id })
          }}
          onClose={() => setRemoving(false)}
        />
      </span>
      {asking ? <SignInAsk ask={asking} /> : null}
    </li>
  )
}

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

/** Whether a registry agent is on the machine already: added, being added, or there by id or name. */
function onMachine(
  agent: RegistryAgentView,
  agents: AgentsView,
  harnesses: readonly HarnessView[],
): boolean {
  if (agent.added || agents.busy?.id === agent.id) return true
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

export function AgentsPanel({ state }: { readonly state: ViewState }) {
  const host = useHost()
  const { agents } = state
  const { harnesses } = state.connection
  const adding = installing(agents, harnesses)
  const offer = useSlots().agentsOffer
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
      {adding ? null : <Steps steps={agents.preparing} />}
      <h2 className="lx-agents-head">On this machine</h2>
      {harnesses.length === 0 && !adding ? (
        <p className="lx-quiet lx-panel-empty">No agent yet.</p>
      ) : (
        <ul className="lx-agents-list">
          {harnesses.map((harness) => (
            <HarnessRow key={harness.id} harness={harness} agents={agents} />
          ))}
          {adding ? <InstallRow agent={adding} steps={agents.preparing} /> : null}
        </ul>
      )}
      {offer ?? null}
      <h2 className="lx-agents-head">Add from the ACP registry</h2>
      <Catalog agents={agents} harnesses={harnesses} />
      <ByCommand agents={agents} harnesses={harnesses} />
    </div>
  )
}
