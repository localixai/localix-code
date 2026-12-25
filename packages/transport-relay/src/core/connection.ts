/**
 * A page's connection to one machine as a pure machine (TERM-118, E5.1): one attempt checks the
 * page's log, is admitted (`core/admission.ts`, held inside), sends `IK` message 1, finishes the
 * handshake on the answer, holds the machine's head to the log, and is connected. With a local
 * address to try, it first opens this computer's own port and runs `IK` there with no admission
 * (localixd `docs/link.md`, "The same stream on this machine"): a port that does not open in
 * time, or a handshake closed or failed there (another machine's key), goes through the relay in
 * the same attempt, and what the left socket says later changes nothing; it ends
 * `disconnected` with its failure's kind, or `blocked` for one that never retries by itself
 * (`core/failure.ts`). Every event carries its attempt, every timer is its attempt's, and a
 * result of an attempt given up or replaced changes nothing. The transport's end is said once.
 * The shell (`browser/connection.ts`) carries out the effects: no other place owns this state.
 */
import type { Admission, AdmissionEffect, AdmissionEvent } from './admission.ts'
import { IDLE, dueOf as admissionDue, step as admissionStep } from './admission.ts'
import type { FailureKind } from './failure.ts'
import { RETRIES, closeKind, statusKind } from './failure.ts'

/** Why a connection went down; `retryAfter` (s) when the relay asked for a wait. */
interface Failure {
  readonly kind: FailureKind
  readonly detail: string
  readonly retryAfter: number | null
}

type ConnectionStage =
  | 'idle'
  | 'checking_trust'
  | 'reaching_local'
  | 'admitting'
  | 'handshaking'
  | 'verifying_peer'
  | 'connected'
  | 'disconnected'
  | 'blocked'

/** Which socket the attempt runs on: this computer's own port, or the relay. */
export type Route = 'local' | 'relay'

export interface Connection {
  readonly stage: ConnectionStage
  /** The socket the attempt's handshake runs on. */
  readonly route: Route
  readonly attempt: number
  /** The machine this attempt reaches. */
  readonly machine: string
  /** When the machine's answer to message 1 is late, while handshaking. */
  readonly answerDue: number | null
  readonly admission: Admission
  /** Why it is down, once it is. */
  readonly failure: Failure | null
  /** Whether the transport's end was said: once only. */
  readonly endSaid: boolean
}

export type ConnectionEvent =
  | { readonly kind: 'connect'; readonly attempt: number; readonly machine: string }
  | {
      readonly kind: 'trust_checked'
      readonly attempt: number
      /** Why the machine cannot be reached: the relay unreachable is `transient`, the machine
       *  not in the page's log or a conflict of logs `trust`. */
      readonly failure: { readonly kind: FailureKind; readonly detail: string } | null
      /** Whether this computer's own port is tried before the relay. */
      readonly local: boolean
    }
  | { readonly kind: 'local_opened'; readonly attempt: number }
  | { readonly kind: 'local_failed'; readonly attempt: number }
  | { readonly kind: 'admission'; readonly attempt: number; readonly event: AdmissionEvent }
  | { readonly kind: 'answered'; readonly attempt: number; readonly route: Route }
  | {
      readonly kind: 'handshake_failed'
      readonly attempt: number
      readonly detail: string
      readonly route: Route
    }
  | {
      readonly kind: 'peer_checked'
      readonly attempt: number
      /** Why the machine's answer is not taken: the page or the machine no longer in the log,
       *  or another history, `trust`; the log not read again, as `core/failure.ts` names it. */
      readonly failure: { readonly kind: FailureKind; readonly detail: string } | null
    }
  | {
      readonly kind: 'closed'
      readonly attempt: number
      readonly code: number
      /** The close's reason, or empty. */
      readonly reason: string
      readonly route: Route
      /** What broke, where this side closed for a record that did not hold: which one, in which
       *  direction and at which step, never what it held. */
      readonly broke?: string
    }
  | { readonly kind: 'close'; readonly attempt: number }
  | { readonly kind: 'due' }

export type ConnectionEffect =
  | { readonly kind: 'check_trust'; readonly attempt: number; readonly machine: string }
  | { readonly kind: 'open_local'; readonly attempt: number }
  | { readonly kind: 'close_local'; readonly attempt: number }
  | { readonly kind: 'admission'; readonly attempt: number; readonly effect: AdmissionEffect }
  | { readonly kind: 'begin_ik'; readonly attempt: number }
  | { readonly kind: 'check_peer'; readonly attempt: number }
  | { readonly kind: 'deliver'; readonly attempt: number }
  | { readonly kind: 'close_socket'; readonly attempt: number }
  | { readonly kind: 'end'; readonly attempt: number; readonly why: FailureKind | 'closed' }

export interface ConnectionStep {
  readonly connection: Connection
  readonly effects: readonly ConnectionEffect[]
}

export const DISCONNECTED: Connection = {
  stage: 'idle',
  route: 'relay',
  attempt: 0,
  machine: '',
  answerDue: null,
  admission: IDLE,
  failure: null,
  endSaid: false,
}

/** The answer of message 2 waited for, as the relay waits for a proof. */
export const ANSWER_MS = 10_000

/** How long this computer's own port may take to open before the relay is tried. */
export const LOCAL_MS = 1_500

const stay = (connection: Connection): ConnectionStep => ({ connection, effects: [] })

/** Down with `kind`: blocked when it never retries by itself; the socket closed; the end said once. */
function down(
  connection: Connection,
  kind: FailureKind,
  detail: string,
  retryAfter: number | null = null,
): ConnectionStep {
  const stage: ConnectionStage = RETRIES[kind] ? 'disconnected' : 'blocked'
  const { attempt } = connection
  const effects: ConnectionEffect[] = [{ kind: 'close_socket', attempt }]
  if (!connection.endSaid) effects.push({ kind: 'end', attempt, why: kind })
  const ended: Connection = {
    ...connection,
    stage,
    answerDue: null,
    failure: { kind, detail, retryAfter },
    endSaid: true,
  }
  return { connection: ended, effects }
}

const LIVE: ReadonlySet<ConnectionStage> = new Set([
  'checking_trust',
  'reaching_local',
  'admitting',
  'handshaking',
  'verifying_peer',
  'connected',
])

const current = (connection: Connection, attempt: number, stages: ReadonlySet<ConnectionStage>) =>
  connection.attempt === attempt && stages.has(connection.stage)

const CHECKING = new Set<ConnectionStage>(['checking_trust'])
const REACHING = new Set<ConnectionStage>(['reaching_local'])
const ADMITTING = new Set<ConnectionStage>(['admitting'])
const HANDSHAKING = new Set<ConnectionStage>(['handshaking'])
const VERIFYING = new Set<ConnectionStage>(['verifying_peer'])
const SERVING = new Set<ConnectionStage>(['connected'])

/** A close as the page's log says it. */
const closeWords = (code: number, reason: string): string =>
  reason === '' ? `closed ${String(code)}` : `closed ${String(code)} ${reason}`

/** The admission machine stepped inside the connection: its effects wrapped, its end read. */
function admit(connection: Connection, event: AdmissionEvent, now: number): ConnectionStep {
  const { attempt } = connection
  const next = admissionStep(connection.admission, event, now)
  const wrapped: ConnectionEffect[] = next.effects.map((effect) => ({
    kind: 'admission',
    attempt,
    effect,
  }))
  const admission = next.state
  if (admission.stage === 'admitted') {
    const handshaking: Connection = {
      ...connection,
      admission,
      stage: 'handshaking',
      answerDue: now + ANSWER_MS,
    }
    return { connection: handshaking, effects: [...wrapped, { kind: 'begin_ik', attempt }] }
  }
  if (admission.stage === 'failed') {
    const { failure } = admission
    const kind =
      'status' in failure
        ? statusKind(failure, 'ticket')
        : 'code' in failure
          ? closeKind({ ...failure, served: false })
          : 'transient'
    const detail = 'code' in failure ? closeWords(failure.code, failure.reason) : failure.why
    const retryAfter = 'retryAfter' in failure ? failure.retryAfter : null
    const ended = down({ ...connection, admission }, kind, detail, retryAfter)
    return { connection: ended.connection, effects: [...wrapped, ...ended.effects] }
  }
  return { connection: { ...connection, admission }, effects: wrapped }
}

/** Through the relay from here, in the same attempt: the local socket dropped, the admission
 *  started afresh. */
function viaRelay(connection: Connection, now: number): ConnectionStep {
  const { attempt, machine } = connection
  const admitting: Connection = {
    ...connection,
    stage: 'admitting',
    route: 'relay',
    answerDue: null,
  }
  const purpose = { purpose: 'connect', device: machine } as const
  const next = admit(admitting, { kind: 'start', attempt, purpose }, now)
  return {
    connection: next.connection,
    effects: [{ kind: 'close_local', attempt }, ...next.effects],
  }
}

/** Whether an event of `route`'s socket is this attempt's now: a left socket's are nobody's. */
const onRoute = (
  connection: Connection,
  attempt: number,
  route: Route,
  stages: ReadonlySet<ConnectionStage>,
) => current(connection, attempt, stages) && connection.route === route

/** A handshake on this computer's port that did not finish: the relay; on the relay: down. */
const unfinished = (connection: Connection, now: number, ended: () => ConnectionStep) =>
  connection.route === 'local' ? viaRelay(connection, now) : ended()

type On = {
  readonly [K in ConnectionEvent['kind']]: (
    connection: Connection,
    event: Extract<ConnectionEvent, { kind: K }>,
    now: number,
  ) => ConnectionStep
}

const ON: On = {
  connect: (connection, { attempt, machine }) => {
    if (attempt <= connection.attempt) return stay(connection)
    // A new attempt: the old one's socket goes, and nothing of it counts from here.
    const closing: ConnectionEffect[] = LIVE.has(connection.stage)
      ? [{ kind: 'close_socket', attempt: connection.attempt }]
      : []
    const fresh: Connection = { ...DISCONNECTED, stage: 'checking_trust', attempt, machine }
    return { connection: fresh, effects: [...closing, { kind: 'check_trust', attempt, machine }] }
  },
  trust_checked: (connection, { attempt, failure, local }, now) => {
    if (!current(connection, attempt, CHECKING)) return stay(connection)
    if (failure) return down(connection, failure.kind, failure.detail)
    if (!local) {
      const admitting: Connection = { ...connection, stage: 'admitting' }
      const purpose = { purpose: 'connect', device: connection.machine } as const
      return admit(admitting, { kind: 'start', attempt, purpose }, now)
    }
    const reaching: Connection = {
      ...connection,
      stage: 'reaching_local',
      answerDue: now + LOCAL_MS,
    }
    return { connection: reaching, effects: [{ kind: 'open_local', attempt }] }
  },
  local_opened: (connection, { attempt }, now) =>
    current(connection, attempt, REACHING)
      ? {
          connection: {
            ...connection,
            stage: 'handshaking',
            route: 'local',
            answerDue: now + ANSWER_MS,
          },
          effects: [{ kind: 'begin_ik', attempt }],
        }
      : stay(connection),
  local_failed: (connection, { attempt }, now) =>
    current(connection, attempt, REACHING) ? viaRelay(connection, now) : stay(connection),
  admission: (connection, { attempt, event }, now) =>
    current(connection, attempt, ADMITTING) ? admit(connection, event, now) : stay(connection),
  answered: (connection, { attempt, route }) =>
    onRoute(connection, attempt, route, HANDSHAKING)
      ? {
          connection: { ...connection, stage: 'verifying_peer', answerDue: null },
          effects: [{ kind: 'check_peer', attempt }],
        }
      : stay(connection),
  handshake_failed: (connection, { attempt, detail, route }, now) =>
    onRoute(connection, attempt, route, HANDSHAKING)
      ? unfinished(connection, now, () => down(connection, 'protocol', detail))
      : stay(connection),
  peer_checked: (connection, { attempt, failure }) => {
    if (!current(connection, attempt, VERIFYING)) return stay(connection)
    if (failure) return down(connection, failure.kind, failure.detail)
    return {
      connection: { ...connection, stage: 'connected' },
      effects: [{ kind: 'deliver', attempt }],
    }
  },
  closed: (connection, { attempt, code, reason, route, broke }, now) => {
    if (!onRoute(connection, attempt, route, LIVE)) return stay(connection)
    const kind = closeKind({ code, reason, served: SERVING.has(connection.stage) })
    const words = closeWords(code, reason)
    const ended = () => down(connection, kind, broke === undefined ? words : `${words}: ${broke}`)
    return HANDSHAKING.has(connection.stage) ? unfinished(connection, now, ended) : ended()
  },
  close: (connection, { attempt }) => {
    if (!current(connection, attempt, LIVE)) return stay(connection)
    const effects: ConnectionEffect[] = [{ kind: 'close_socket', attempt }]
    if (!connection.endSaid) effects.push({ kind: 'end', attempt, why: 'closed' })
    return {
      connection: {
        ...connection,
        stage: 'disconnected',
        answerDue: null,
        failure: null,
        endSaid: true,
      },
      effects,
    }
  },
  due: (connection, _event, now) => {
    if (ADMITTING.has(connection.stage)) return admit(connection, { kind: 'due' }, now)
    const late = connection.answerDue !== null && now >= connection.answerDue
    if (!late) return stay(connection)
    if (REACHING.has(connection.stage)) return viaRelay(connection, now)
    return HANDSHAKING.has(connection.stage)
      ? unfinished(connection, now, () => down(connection, 'transient', 'no answer'))
      : stay(connection)
  },
}

export function stepConnection(
  connection: Connection,
  event: ConnectionEvent,
  now: number,
): ConnectionStep {
  const on = ON[event.kind] as (
    connection: Connection,
    event: ConnectionEvent,
    now: number,
  ) => ConnectionStep
  return on(connection, event, now)
}

/** The one moment the live attempt waits for, if any: the admission's while admitting, else the
 *  local port's or the answer's. An attempt that ended waits for none, so no timer outlives it. */
export const connectionDue = (connection: Connection): number | null => {
  if (!LIVE.has(connection.stage)) return null
  return ADMITTING.has(connection.stage) ? admissionDue(connection.admission) : connection.answerDue
}
