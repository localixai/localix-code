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
  SignInState,
  ViewState,
} from '@localix-code/contracts'
import { busyWith } from '@localix-code/contracts'
import { useEffect } from 'react'

import { HarnessIcon } from '../controls/harness-icon.tsx'
import { FROM_PLAN, Steps } from '../controls/step-flow-parts.tsx'
import { AgentsProvider } from '../agents-context.tsx'
import { useSaidOnce } from '../toast/said-once.ts'
import { useHost } from '../host.tsx'
import { ShimmerText } from '../motion/shimmer-text.tsx'
import { InstallRow, installing } from './agent-install.tsx'
import { RegistryGroup } from './agent-catalog.tsx'
import { Group } from './daemon-rows.tsx'
import { HarnessActs } from './harness-acts.tsx'
import { HarnessSignIn } from './harness-sign-in.tsx'
import { SignInUnderWay } from './agent-sign-in.tsx'

const SIGNED_WORDS: Readonly<Record<SignInState, string | null>> = {
  authenticated: 'Signed in',
  unauthenticated: 'Not signed in',
  not_required: null,
  unknown: null,
}

/** A harness's state as a person reads it (the daemon's word otherwise, a word it may add);
 *  null, nothing worth saying beside its name. */
const STATE_WORDS: Readonly<Record<string, string | null>> = {
  ready: null,
  missing: 'Not installed',
  unsupported: 'Not for this system',
  failed: 'Did not start',
  starting: 'Starting…',
}
const stateWords = (state: string): string | null =>
  state in STATE_WORDS ? (STATE_WORDS[state] ?? null) : state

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
  return [stateWords(harness.state), sign ?? SIGNED_WORDS[signed]].filter(Boolean).join(' · ')
}

function HarnessRow({ harness, agents }: { harness: HarnessView; agents: AgentsView }) {
  const busy = busyFor(agents, harness.id)
  const said = harnessSaid(harness, agents)
  return (
    <li className="lx-agents-row">
      <HarnessIcon svg={harness.icon} name={harness.name} size={18} />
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
        <HarnessActs harness={harness} agents={agents} />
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

/** The daemon's steps while it makes harnesses ready, and a failed one kept once all ended: the
 *  flow's step list, each with its state and why it failed. */
function PrepSteps({ steps }: { readonly steps: readonly PrepStep[] }) {
  if (steps.length === 0) return null
  return (
    <div className="lx-flow-well lx-agents-steps" aria-live="polite">
      <Steps
        steps={steps.map((step, index) => ({
          id: `${step.kind}-${step.harness ?? index}`,
          label: stepWords(step),
          state: FROM_PLAN[step.state],
          detail: step.error,
        }))}
      />
    </div>
  )
}

export function AgentsPanel({ state }: { readonly state: ViewState }) {
  const host = useHost()
  const { agents } = state
  const { harnesses } = state.connection
  const adding = installing(agents, harnesses)
  // An install or a removal that failed is said as the page's toast, once.
  useSaidOnce(agents.failed?.message ?? null)
  useEffect(() => {
    host.post({ type: 'agents.catalog' })
  }, [host])
  // The panel is drawn outside the app's tree too (a phone's server sheet): it gives its rows the
  // agents it was given, so the sign-in under way under a row reads the same state as the row.
  return (
    <AgentsProvider agents={agents} harnesses={harnesses} draftModel={null} favourites={[]}>
      <div className="lx-settings-stack">
        <Group head="On This Machine">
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
          {/* What comes after an action stands under the agents, never over them: a row a
              finger is on does not move when the answer arrives. */}
          {adding ? null : <PrepSteps steps={agents.preparing} />}
          {agents.notes.map((note) => (
            <p key={note} className="lx-agents-said">
              {note}
            </p>
          ))}
        </Group>
        <RegistryGroup agents={agents} harnesses={harnesses} />
      </div>
    </AgentsProvider>
  )
}
