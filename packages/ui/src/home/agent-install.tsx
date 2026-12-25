/**
 * An agent being added, drawn among those on the machine from the moment it is asked for: its
 * mark and name, the step the daemon is on, and a thin bar of how far the install has come. While
 * a step downloads and its size is known, the row says how much of it is here and the bar fills by
 * its bytes; else it fills by the steps done. Before the first step it is a quiet stripe that
 * moves, and it stands still under Reduce Motion.
 */
import type {
  AgentAction,
  AgentsView,
  HarnessId,
  HarnessView,
  PrepState,
  PrepStep,
  RegistryAgentView,
} from '@localix-code/contracts'
import { installRunning } from '@localix-code/contracts'

import { HarnessIcon } from '../controls/harness-icon.tsx'
import { ProgressBar } from '../controls/progress-bar.tsx'
import { cn } from '../kit/cn.ts'
import { ShimmerText } from '../motion/shimmer-text.tsx'
import { megabytes } from './app-updates.ts'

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

/** Whether the computer is putting `id` in now, by its own word: asked for by any device, or an
 *  adapter it installs for an agent it found. */
export const putsIn = (steps: readonly PrepStep[], id: HarnessId): boolean =>
  steps.some((step) => step.harness === id && RUNNING[step.state])

/** What a step downloads: the bytes here and the size of it all; null while either is not known. */
function downloadOf(step: PrepStep): { readonly here: number; readonly size: number } | null {
  const { received, size } = step
  return received === null || size === null || size === 0
    ? null
    : { here: Math.min(received, size), size }
}

/** How far one step has come, 0 to 1: one that runs, by its bytes. */
function stepShare(step: PrepStep): number {
  if (FINISHED[step.state]) return 1
  const download = downloadOf(step)
  return download && RUNNING[step.state] ? download.here / download.size : 0
}

/** How far the steps have come, 0 to 1; null before the daemon has said any. */
export function installShare(steps: readonly PrepStep[]): number | null {
  if (steps.length === 0) return null
  return steps.reduce((sum, step) => sum + stepShare(step), 0) / steps.length
}

/** The bytes that come in now; null while nothing does, or once all of it is here and what is left
 *  is the installing. */
function comesIn(
  steps: readonly PrepStep[],
): { readonly here: number; readonly size: number } | null {
  const step = steps.find((each) => RUNNING[each.state])
  const download = step === undefined ? null : downloadOf(step)
  return download !== null && download.here < download.size ? download : null
}

/** Whether the install is at a download whose size is known: its share and its words run. */
export const downloads = (steps: readonly PrepStep[]): boolean => comesIn(steps) !== null

/** What the install does now, in a few words. */
export function stepNow(steps: readonly PrepStep[]): string {
  const step = steps.find((each) => RUNNING[each.state])
  if (!step) return 'Installing…'
  const download = comesIn(steps)
  if (download)
    return `Downloading ${Math.floor(download.here / 1e6)} of ${megabytes(download.size)}`
  const what = [step.name, step.version].filter(Boolean).join(' ')
  return what ? `Installing ${what}…` : 'Installing…'
}

/** What is at work now, in words: ones that stand are swept by light, a count that runs is plain and
 *  its digits keep their places. */
export function WorkSaid(props: {
  readonly runs: boolean
  readonly className?: string
  readonly children: string
}) {
  const { runs, className, children } = props
  return runs ? (
    <span className={cn('lx-counts', className)}>{children}</span>
  ) : (
    <ShimmerText {...(className === undefined ? {} : { className })}>{children}</ShimmerText>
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
      <HarnessIcon svg={agent.icon} name={agent.name} size={18} />
      <span className="lx-agents-text">
        <span className="lx-agents-name">{agent.name}</span>
        <WorkSaid runs={downloads(steps)} className="lx-agents-said">
          {stepNow(steps)}
        </WorkSaid>
        <ProgressBar share={installShare(steps)} label={`Installing ${agent.name}`} />
      </span>
    </li>
  )
}
