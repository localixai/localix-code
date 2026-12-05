/**
 * A server of this phone in a few words, as a row or a sheet's head says it (Installing 42%,
 * Running, Stopped, Failed), and what its install is doing now; and the change a person feels in
 * the hand when an install ends (`feel`): done when it runs, a warning when it fails.
 */
import type { AgentKey, Job, LocalServer, Phase, StepState } from './local-wire.ts'

const WORDS: { readonly [P in Phase]: string } = {
  stopped: 'Stopped',
  installing: 'Installing',
  starting: 'Starting…',
  running: 'Running',
  stopping: 'Stopping…',
  failed: 'Failed',
}

/** Whether the server is busy: a person's action on it waits. */
export const BUSY: { readonly [P in Phase]: boolean } = {
  stopped: false,
  installing: true,
  starting: true,
  running: false,
  stopping: true,
  failed: false,
}

/** Whether a step is under way, for the words of what the install does now. */
const UNDER_WAY: { readonly [S in StepState]: boolean } = {
  waiting: false,
  running: true,
  done: false,
  failed: false,
}

/** A share as a whole percent. */
const percent = (share: number): string => `${Math.round(share * 100)}%`

/** The server's state in a few words. */
export function statusOf(server: LocalServer): string {
  const job = server.job
  if (server.phase === 'installing' && job !== null) return `Installing ${percent(job.share)}`
  return WORDS[server.phase]
}

/** What a person feels as a server's phase moves: an install that ran or failed. */
export function cueOf(before: Phase | undefined, after: Phase): 'done' | 'stopped' | null {
  const was = before === undefined ? false : BUSY[before]
  if (!was) return null
  if (after === 'running') return 'done'
  return after === 'failed' ? 'stopped' : null
}

/** The harness's id in localixd of each agent a server of this phone holds. */
export const HARNESS_OF: { readonly [A in AgentKey]: string } = {
  claude: 'claude-acp',
  codex: 'codex-acp',
  llx: 'localix-cli',
}

/** Whether the install's steps show: while it installs or after it failed, not on a start. */
export const STEPS_SHOWN: { readonly [P in Phase]: boolean } = {
  stopped: false,
  installing: true,
  starting: false,
  running: false,
  stopping: false,
  failed: true,
}

const ENDED_BADLY: { readonly [S in StepState]: boolean } = {
  waiting: false,
  running: false,
  done: false,
  failed: true,
}

const DONE: { readonly [S in StepState]: boolean } = {
  waiting: false,
  running: false,
  done: true,
  failed: false,
}

/** An install told in one line. */
export interface InstallLine {
  /** Where it is: running, done, or failed. */
  readonly state: StepState
  /** The step that runs or stopped it; "Ready" when none runs. */
  readonly title: string
  /** What that step does now, or why it failed. */
  readonly said: string | null
  readonly done: number
  readonly total: number
  /** The line's end: the share done, or the steps done of all once it failed. */
  readonly end: string
}

/** An install in one line: the step that runs or stopped it, its words, and how far it is. */
export function lineOf(job: Job, failed: boolean): InstallLine {
  const done = job.steps.filter((each) => DONE[each.state]).length
  const total = job.steps.length
  if (failed) {
    const stopped = job.steps.find((each) => ENDED_BADLY[each.state])
    return {
      state: 'failed',
      title: stopped?.label ?? 'Stopped at a step',
      said: stopped?.why ?? null,
      done,
      total,
      end: `${done}/${total}`,
    }
  }
  const running = job.steps.find((each) => UNDER_WAY[each.state])
  return {
    state: running === undefined ? 'done' : 'running',
    title: running?.label ?? 'Ready',
    said: running?.detail ?? null,
    done,
    total,
    end: percent(job.share),
  }
}
