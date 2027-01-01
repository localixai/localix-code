/**
 * The agents panel, over the screen: the harnesses the daemon knows, each signed in or out by its
 * own ways and, when it was added from the ACP registry or by its command, removed; then (under a
 * finger one step away, on a page of its own, Add an Agent) a form, folded over the list,
 * that adds one by its command, and the registry's agents, each added by its button. Opening
 * it asks the daemon for the registry's list and each signing harness's state; what is being
 * done, the daemon's steps and what went wrong are said in it. An agent being added is among
 * those on the machine at once, with its progress; the registry offers none already there, by
 * its id or its name (one found on PATH has an id of its own). Nothing the machine would refuse
 * this device is offered (`AgentRights`): a device that may not add agents has no registry, and
 * one that may neither add nor sign them in reads one line of where that is changed.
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
import type { ReactNode } from 'react'
import { useEffect, useState } from 'react'

import { HarnessIcon } from '../controls/harness-icon.tsx'
import { FROM_PLAN, Steps } from '../controls/step-flow-parts.tsx'
import { AgentsProvider } from '../agents-context.tsx'
import { useSaidOnce } from '../toast/said-once.ts'
import { useHost } from '../host.tsx'
import { ShimmerText } from '../motion/shimmer-text.tsx'
import { InstallRow, installing } from './agent-install.tsx'
import { RegistryGroup } from './agent-catalog.tsx'
import { noLayer } from '../controls/dialog-hooks.ts'
import { useCoarse } from '../lib/screen.ts'
import { useSlots } from '../slots.tsx'
import { Page } from './panel-page.tsx'
import { Group, Row } from '../controls/setting-rows.tsx'
import type { MenuAsk } from '../controls/menu.tsx'
import type { AgentRights } from '../lib/agent-rights.ts'
import { rightsOf } from '../lib/agent-rights.ts'
import { HarnessActs } from './harness-acts.tsx'
import { HarnessSignIn } from './harness-sign-in.tsx'
import { HarnessUnder } from './harness-under.tsx'
import { accountOf, accountSaid } from './plan-usage.tsx'

const SIGNED_WORDS: Readonly<Record<SignInState, string | null>> = {
  authenticated: 'Signed in',
  unauthenticated: 'Not signed in',
  not_required: null,
  unknown: null,
}

/** Said of an agent that answers no `auth/status`: whether it is signed in is not known. */
const CANNOT_SAY = 'Sign-in not known'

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

/** Whether the agent was asked how its sign-in stands and could not tell, by a status it does not
 *  know or by none at all; one not asked yet has nothing to say. */
const answered = (agents: AgentsView, id: HarnessId): boolean =>
  agents.cannotSay.includes(id) || agents.signedIn[id] !== undefined

/**
 * What a harness's line says under its name: its state when it is not simply ready, and its
 * account (plan and email) or whether it is signed in. Empty when there is nothing to say.
 */
export function harnessSaid(harness: HarnessView, agents: AgentsView): string {
  const signed = agents.signedIn[harness.id] ?? 'unknown'
  const account = accountOf(agents.accounts[harness.id])
  // Signed in with a known account, its plan and email say more than "Signed in".
  const sign = account ? accountSaid(account) : null
  // A sign-in the agent just refused leaves it signed out, whatever it can say of itself.
  const refused = agents.failed?.id === harness.id && agents.failed.action === 'signin'
  const unknown = signed === 'unknown' ? (refused ? SIGNED_WORDS.unauthenticated : null) : null
  const unsaid = signed === 'unknown' && answered(agents, harness.id) ? CANNOT_SAY : null
  return [stateWords(harness.state), sign ?? SIGNED_WORDS[signed] ?? unknown ?? unsaid]
    .filter(Boolean)
    .join(' · ')
}

/** Said where this device may use the agents but neither add nor sign them in. */
const READ_ONLY =
  'This device can use the agents here. Adding them and signing them in takes the role Manage, ' +
  'given from a device that has it: Settings › Computers › this computer › Advanced › Devices.'

/**
 * Asks the row's ways to open once its agent is signed out (a switch of account with several):
 * the Sign In list mounts only then, and takes the ask as it does. A sign-out that failed drops
 * it, so a later sign-out opens nothing unasked.
 */
function useChooseWay(agents: AgentsView, id: HarnessId) {
  const [ask, setAsk] = useState<MenuAsk | null>(null)
  const failed = agents.failed?.id === id
  useEffect(() => {
    if (failed) setAsk(null)
  }, [failed])
  return { ask, choose: () => setAsk({ asked: () => setAsk(null) }) }
}

function HarnessRow(props: {
  readonly harness: HarnessView
  readonly agents: AgentsView
  readonly may: AgentRights
}) {
  const { harness, agents, may } = props
  const busy = busyFor(agents, harness.id)
  const said = harnessSaid(harness, agents)
  const ways = useChooseWay(agents, harness.id)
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
        <HarnessSignIn harness={harness} agents={agents} login={may.login} openAsk={ways.ask} />
        <HarnessActs harness={harness} agents={agents} may={may} chooseWay={ways.choose} />
      </span>
      <HarnessUnder harness={harness} />
    </li>
  )
}

/** A step the page shows in its own place: the registry's list waits as a list does. */
const SHOWN_ELSEWHERE = 'registry'

const STEP_WORDS: Readonly<Record<string, string>> = {
  runtime: 'Getting Node.js',
}

function stepWords(step: PrepStep): string {
  const what = [step.name ?? step.harness, step.version].filter(Boolean).join(' ')
  return STEP_WORDS[step.kind] ?? (what ? `Installing ${what}` : step.kind)
}

/** The daemon's steps while it makes harnesses ready, and a failed one kept once all ended: the
 *  flow's step list, each with its state and why it failed. */
function PrepSteps(props: { readonly steps: readonly PrepStep[] }) {
  const steps = props.steps.filter((step) => step.kind !== SHOWN_ELSEWHERE || step.error !== null)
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

/**
 * The agents here (`children`) and where more are added: the registry under them with a pointer;
 * under a finger a page of its own one step away, since the agents here are what the page is for
 * and a hundred others would push them out of sight.
 */
function AddingPlace(props: {
  readonly agents: AgentsView
  readonly harnesses: readonly HarnessView[]
  /** Whether this device may add agents on the machine. */
  readonly manage: boolean
  readonly children: ReactNode
}) {
  const { agents, harnesses, manage, children } = props
  const paged = useCoarse()
  const [adds, setAdds] = useState(false)
  // The system's Back goes up from that page to the agents, as the head's does.
  const useLayer = useSlots().useLayer ?? noLayer
  useLayer(paged && adds, () => setAdds(false))
  if (!manage) return <div className="lx-settings-stack">{children}</div>
  const registry = <RegistryGroup agents={agents} harnesses={harnesses} paged={paged} />
  if (paged && adds)
    return (
      <Page title="Add an Agent" back={() => setAdds(false)}>
        {registry}
      </Page>
    )
  return (
    <div className="lx-settings-stack">
      {children}
      {paged ? (
        <Group>
          <Row name="Add an Agent" open={() => setAdds(true)} />
        </Group>
      ) : (
        registry
      )}
    </div>
  )
}

export function AgentsPanel({ state }: { readonly state: ViewState }) {
  const host = useHost()
  const { agents } = state
  const { harnesses } = state.connection
  const adding = installing(agents, harnesses)
  const may = rightsOf(state.connection.denied)
  // An install or a removal that failed is said as the page's toast, once; a sign-in the agent
  // refused is said under its row (`harness-under.tsx`).
  const failed = agents.failed
  useSaidOnce(failed && failed.action !== 'signin' ? failed.message : null)
  useEffect(() => {
    host.post({ type: 'agents.catalog' })
  }, [host])
  // The panel is drawn outside the app's tree too (a phone's server sheet): it gives its rows the
  // agents it was given, so the sign-in under way under a row reads the same state as the row.
  return (
    <AgentsProvider
      agents={agents}
      harnesses={harnesses}
      draftModel={null}
      favourites={[]}
      computer={state.system?.name ?? null}
      denied={state.connection.denied}
    >
      <AddingPlace agents={agents} harnesses={harnesses} manage={may.manage}>
        <Group head="On This Computer">
          {harnesses.length === 0 && !adding ? (
            <p className="lx-quiet lx-panel-empty">No agent yet.</p>
          ) : (
            <ul className="lx-agents-list">
              {harnesses.map((harness) => (
                <HarnessRow key={harness.id} harness={harness} agents={agents} may={may} />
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
          {!may.manage && !may.login ? <p className="lx-agents-said">{READ_ONLY}</p> : null}
        </Group>
      </AddingPlace>
    </AgentsProvider>
  )
}
