/**
 * The phone setting up its first server, as its shell would tell a window (TERM-123): its install
 * plan in its own words (`plan.rs`: Ubuntu, the system's tools, Node.js, localixd, its settings,
 * each agent, their check, the start), each step's share and what it does now, a stop with why,
 * and the server running. The catalogue's first-server story is told these
 * (`apps/catalog/src/phone-story.tsx`).
 */
import type { PhoneJob, PhoneServer, PhoneServers, PhoneStep } from '@localix-code/contracts'

/** The plan's steps, and what each says while it runs, as the install reports it. */
const PLAN: readonly (readonly [
  PhoneStep['step'],
  PhoneStep['agent'],
  string,
  readonly string[],
])[] = [
  ['ubuntu', null, 'Ubuntu 24.04', ['Fetching Ubuntu 24.04, 12 of 78 MB', 'Unpacking']],
  ['tools', null, 'System tools', ['Unpacking 96 of 412 packages']],
  ['node', null, 'Node.js 22', ['Fetching node-v22.12.0-linux-arm64']],
  ['localixd', null, 'localixd 0.9.0', ['Fetching localixd 0.9.0']],
  ['setup', null, 'Settings and access', ['Writing the server’s keys']],
  ['agent', 'claude', 'Claude Code', ['npm install --global @anthropic-ai/claude-code']],
  ['agent', 'codex', 'Codex', ['npm install --global @openai/codex']],
  ['check', null, 'Agents ready', ['Asking each agent its version']],
  ['start', null, 'Start', ['Starting localixd']],
]

/** Where the install is: the step under way and how far into its reports, or stopped there. */
export interface PhoneAt {
  readonly step: number
  readonly report: number
  readonly stopped: boolean
}

function jobAt(at: PhoneAt): PhoneJob {
  const steps = PLAN.map(([step, agent, label, doing], index): PhoneStep => {
    const now = index === at.step
    const state = index < at.step ? 'done' : now ? (at.stopped ? 'failed' : 'running') : 'waiting'
    return {
      step,
      agent,
      label,
      state,
      done: now ? (at.report + 1) / (doing.length + 1) : null,
      detail: now && !at.stopped ? (doing[at.report] ?? null) : null,
      why: now && at.stopped ? 'No room left on the phone: it needs 1.2 GB more.' : null,
    }
  })
  return { steps, share: at.step / PLAN.length }
}

function serverAt(at: PhoneAt): PhoneServer {
  const ready = at.step >= PLAN.length
  return {
    id: 's1',
    name: 'Pixel Server',
    agents: ['claude', 'codex'],
    port: ready ? 4100 : null,
    phase: ready ? 'running' : at.stopped ? 'failed' : 'installing',
    why: at.stopped ? 'No room left on the phone: it needs 1.2 GB more.' : null,
    job: jobAt(at),
    installed: ready,
    versions: {
      ubuntu: '24.04',
      node: '22.12.0',
      localixd: '0.9.0',
      system: null,
      agents: {},
      refused: null,
    },
    offer: { layers: [], urgent: false },
    waiting: false,
  }
}

/** The install moved on by one report: the step's next line, or the next step. */
export function nextReport(at: PhoneAt): PhoneAt {
  const doing = PLAN[at.step]?.[3] ?? []
  if (at.report + 1 < doing.length) return { ...at, report: at.report + 1 }
  return { step: at.step + 1, report: 0, stopped: false }
}

export const PHONE_START: PhoneAt = { step: 0, report: 0, stopped: false }

export function phoneAtOf(said: string | null): PhoneAt | null {
  if (said === null) return null
  if (said === 'stopped') return { step: 2, report: 0, stopped: true }
  if (said === 'ready') return { step: PLAN.length, report: 0, stopped: false }
  const step = Number(said)
  return Number.isInteger(step) ? { step, report: 0, stopped: false } : null
}

/** Servers as the shell tells them: one server, at `at`. */
export function phoneServersAt(at: PhoneAt): PhoneServers {
  const state = { servers: [serverAt(at)] }
  return {
    subscribe: () => () => undefined,
    snapshot: () => state,
    start: () => Promise.resolve(),
  } as unknown as PhoneServers
}

/** The step the server is ready at: past the plan's last. */
export const PHONE_READY: PhoneAt = { step: PLAN.length, report: 0, stopped: false }
