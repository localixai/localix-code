/**
 * A server of this phone in a few words, as a row or a sheet's head says it (Installing 42%,
 * Running, Stopped, Failed), what its install is doing now in one line, which of its parts show in
 * each phase, and the change a person feels in the hand when an install ends: done when it runs,
 * a warning when it fails. Pure: the phone's screens read these.
 */
import type {
  Phase as ConnectionPhase,
  PhoneJob,
  PhonePhase,
  PhoneServer,
  PhoneStepState,
} from '@localix-code/contracts'

/** Why the shell refused an act, in its own words. */
export const whyOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

const WORDS: { readonly [P in PhonePhase]: string } = {
  stopped: 'Stopped',
  installing: 'Installing',
  starting: 'Starting…',
  running: 'Running',
  stopping: 'Stopping…',
  failed: 'Failed',
}

/** Whether the server is busy: a person's action on it waits. */
export const BUSY: { readonly [P in PhonePhase]: boolean } = {
  stopped: false,
  installing: true,
  starting: true,
  running: false,
  stopping: true,
  failed: false,
}

/** Whether the install's steps show: while it installs or after it failed, not on a start. */
export const STEPS_SHOWN: { readonly [P in PhonePhase]: boolean } = {
  stopped: false,
  installing: true,
  starting: false,
  running: false,
  stopping: false,
  failed: true,
}

/**
 * Whether the sheet shows its Start or Stop row: not while it installs (the line says so) nor
 * after a failure (Retry above it starts the server), so one thing is never offered twice.
 */
export const POWER_SHOWN: { readonly [P in PhonePhase]: boolean } = {
  stopped: true,
  installing: false,
  starting: true,
  running: true,
  stopping: true,
  failed: false,
}

const UNDER_WAY: { readonly [S in PhoneStepState]: boolean } = {
  waiting: false,
  running: true,
  done: false,
  failed: false,
}

const ENDED_BADLY: { readonly [S in PhoneStepState]: boolean } = {
  waiting: false,
  running: false,
  done: false,
  failed: true,
}

const DONE: { readonly [S in PhoneStepState]: boolean } = {
  waiting: false,
  running: false,
  done: true,
  failed: false,
}

/** A share as a whole percent. */
const percent = (share: number): string => `${Math.round(share * 100)}%`

/** Megabytes, as a person reads a download's size. */
export const megabytes = (bytes: number): string => `${Math.round(bytes / 1_000_000)} MB`

/** The server's state in a few words. */
export function statusOf(server: PhoneServer): string {
  const job = server.job
  if (server.phase === 'installing' && job !== null) return `Installing ${percent(job.share)}`
  return WORDS[server.phase]
}

/**
 * A sheet's head over the server: its state in a few words, without the share when the install's
 * own line under it already shows how far it is.
 */
export function headOf(server: PhoneServer, lineShown: boolean): string {
  return lineShown ? WORDS[server.phase] : statusOf(server)
}

/** What a person feels as a server's phase moves: an install that ran or failed. */
export function cueOf(
  before: PhonePhase | undefined,
  after: PhonePhase,
): 'done' | 'stopped' | null {
  const was = before === undefined ? false : BUSY[before]
  if (!was) return null
  if (after === 'running') return 'done'
  return after === 'failed' ? 'stopped' : null
}

/** An install told in one line. */
export interface InstallLineWords {
  /** Where it is: running, done, or failed. */
  readonly state: PhoneStepState
  /** The step that runs, is about to, or stopped it; "Ready" once every step is done. */
  readonly title: string
  /** What that step does now, or that it stopped there. */
  readonly said: string | null
  readonly done: number
  readonly total: number
  /** The line's end: the share done, or the steps done of all once it failed. */
  readonly end: string
}

/** An install in one line: the step that runs or stopped it, its words, and how far it is. */
export function lineOf(job: PhoneJob, failed: boolean): InstallLineWords {
  const done = job.steps.filter((each) => DONE[each.state]).length
  const total = job.steps.length
  if (failed) {
    const stopped = job.steps.find((each) => ENDED_BADLY[each.state])
    return {
      state: 'failed',
      title: stopped?.label ?? 'Stopped at a step',
      // Why stands whole under the line, with Retry: the line only says where it stopped.
      said: 'Stopped here',
      done,
      total,
      end: `${done}/${total}`,
    }
  }
  // Before the first step begins, the step about to run is on its way: never "Ready".
  const running =
    job.steps.find((each) => UNDER_WAY[each.state]) ?? job.steps.find((each) => !DONE[each.state])
  return {
    state: running === undefined ? 'done' : 'running',
    title: running?.label ?? 'Ready',
    said: running?.detail ?? null,
    done,
    total,
    end: percent(job.share),
  }
}

/** What the stopped cover says over a chat whose server stands stopped or failed; null else. */
const COVERS: { readonly [P in PhonePhase]: ((name: string) => string) | null } = {
  stopped: (name) => `${name} is stopped`,
  failed: (name) => `${name} stopped`,
  installing: null,
  starting: null,
  running: null,
  stopping: null,
}

export function coverOf(server: PhoneServer): { title: string; why: string | null } | null {
  const said = COVERS[server.phase]
  return said ? { title: said(server.name), why: server.why } : null
}

/** The chat's phases in which it no longer tries to reach localixd by itself. */
const GAVE_UP: readonly ConnectionPhase[] = ['failed', 'stopped', 'missing']

/** Whether a chat in `connection` connects again now that its server stands in `server`. */
export function reconnects(server: PhonePhase, connection: ConnectionPhase): boolean {
  return server === 'running' && GAVE_UP.includes(connection)
}
