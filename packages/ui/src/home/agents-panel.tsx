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
  SignInState,
  ViewState,
} from '@localix-code/contracts'
import { busyWith, installRunning } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useEffect, useState } from 'react'

import { IconButton } from '../controls/button.tsx'
import { Dialog } from '../controls/dialog.tsx'
import { HarnessIcon } from '../controls/harness-icon.tsx'
import { AgentsProvider } from '../agents-context.tsx'
import { useHost } from '../host.tsx'
import { ShimmerText } from '../motion/shimmer-text.tsx'
import { InstallRow, installing } from './agent-install.tsx'
import { AgentCatalog } from './agent-catalog.tsx'
import { HarnessSignIn } from './harness-sign-in.tsx'
import { SignInUnderWay } from './agent-sign-in.tsx'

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
  const action = busyWith(agents, id)
  return action ? BUSY_WORDS[action] : null
}

/**
 * What a harness's line says under its name: its state when it is not simply ready, and its
 * account (plan and email) or whether it is signed in. Empty when there is nothing to say.
 */
export function harnessSaid(harness: HarnessView, agents: AgentsView): string {
  const signed = agents.signedIn[harness.id] ?? 'unknown'
  const accounts = agents.accounts[harness.id] ?? []
  const account = accounts.find((each) => each.active) ?? accounts[0]
  // Signed in with a known account, its plan and email say more than "Signed in".
  const sign = account ? [account.label, account.email].filter(Boolean).join(' · ') : null
  return [QUIET_STATES.has(harness.state) ? null : harness.state, sign ?? SIGNED_WORDS[signed]]
    .filter(Boolean)
    .join(' · ')
}

function HarnessRow({ harness, agents }: { harness: HarnessView; agents: AgentsView }) {
  const host = useHost()
  const busy = busyFor(agents, harness.id)
  // Its own change, or the one install the daemon runs at a time, holds its Remove.
  const locked = busyWith(agents, harness.id) !== null || installRunning(agents) !== null
  const [removing, setRemoving] = useState(false)
  const said = harnessSaid(harness, agents)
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
      <SignInUnderWay harness={harness} />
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

export function AgentsPanel({ state }: { readonly state: ViewState }) {
  const host = useHost()
  const { agents } = state
  const { harnesses } = state.connection
  const adding = installing(agents, harnesses)
  useEffect(() => {
    host.post({ type: 'agents.catalog' })
  }, [host])
  // The panel is drawn outside the app's tree too (a phone's server sheet): it gives its rows the
  // agents it was given, so the sign-in under way under a row reads the same state as the row.
  return (
    <AgentsProvider agents={agents} harnesses={harnesses} draftModel={null} favourites={[]}>
      <div className="lx-agents">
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
        {/* What comes after an action stands under the agents, never over them: a row a finger
            is on does not move when the answer arrives. */}
        {adding ? null : <Steps steps={agents.preparing} />}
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
        <AgentCatalog agents={agents} harnesses={harnesses} />
      </div>
    </AgentsProvider>
  )
}
