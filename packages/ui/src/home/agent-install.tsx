/**
 * An agent being added, drawn among those on the machine from the moment it is asked for: its
 * mark and name, the step the daemon is on, and a thin bar of how far the install has come.
 * The daemon reports steps, not bytes, so the bar fills by the steps done; before its first step
 * it is a quiet stripe that moves, and it stands still under Reduce Motion.
 */
import type {
  AgentAction,
  AgentsView,
  HarnessView,
  PrepState,
  PrepStep,
  RegistryAgentView,
} from '@localix-code/contracts'
import { installRunning } from '@localix-code/contracts'

import { HarnessIcon } from '../controls/harness-icon.tsx'
import { ShimmerText } from '../motion/shimmer-text.tsx'

/** Which actions put an agent on the machine before the daemon says it is there. */
const ADDS: { readonly [A in AgentAction]: boolean } = {
  add: true,
  remove: false,
  signin: false,
  signout: false,
}

const FINISHED: { readonly [S in PrepState]: boolean } = {
  waiting: false,
  running: false,
  done: true,
  failed: false,
}

const RUNNING: { readonly [S in PrepState]: boolean } = {
  waiting: false,
  running: true,
  done: false,
  failed: false,
}

/** The registry's agent being added, while the daemon does not list it yet; null for none. */
export function installing(
  agents: AgentsView,
  harnesses: readonly HarnessView[],
): RegistryAgentView | null {
  const busy = installRunning(agents)
  if (!busy || !ADDS[busy.action]) return null
  if (harnesses.some((harness) => harness.id === busy.id)) return null
  return agents.available.find((agent) => agent.id === busy.id) ?? null
}

/** How far the steps have come, 0 to 1; null before the daemon has said any. */
function installShare(steps: readonly PrepStep[]): number | null {
  if (steps.length === 0) return null
  const done = steps.filter((step) => FINISHED[step.state]).length
  return done / steps.length
}

function stepNow(steps: readonly PrepStep[]): string {
  const step = steps.find((each) => RUNNING[each.state])
  if (!step) return 'Installing…'
  const what = [step.name, step.version].filter(Boolean).join(' ')
  return what ? `Installing ${what}…` : 'Installing…'
}

/** The bar: filled to `share`, or the moving stripe while it is not known. */
function InstallBar({ share, name }: { readonly share: number | null; readonly name: string }) {
  const known = share !== null
  return (
    <span
      className="lx-install-bar"
      role="progressbar"
      aria-label={`Installing ${name}`}
      aria-valuemin={known ? 0 : undefined}
      aria-valuemax={known ? 100 : undefined}
      aria-valuenow={known ? Math.round(share * 100) : undefined}
      data-known={known ? '' : undefined}
    >
      <span
        className="lx-install-fill"
        style={known ? { transform: `scaleX(${Math.max(share, 0.04)})` } : undefined}
      />
    </span>
  )
}

export function InstallRow({
  agent,
  steps,
}: {
  readonly agent: RegistryAgentView
  readonly steps: readonly PrepStep[]
}) {
  return (
    <li className="lx-agents-row" aria-busy="true">
      <HarnessIcon svg={agent.icon} name={agent.name} size={16} />
      <span className="lx-agents-text">
        <span className="lx-agents-name">{agent.name}</span>
        <ShimmerText className="lx-agents-said">{stepNow(steps)}</ShimmerText>
        <InstallBar share={installShare(steps)} name={agent.name} />
      </span>
    </li>
  )
}
