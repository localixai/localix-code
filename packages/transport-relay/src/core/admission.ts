/**
 * A page's admission at the relay as a pure machine (localixd `docs/link.md`, "A browser",
 * "Admission"; TERM-118, the plan's 3.4): one attempt asks a ticket, opens the socket with it,
 * takes the relay's challenge, has the device key sign the proof and sends it. Every result
 * carries its attempt: one of an attempt given up or replaced changes nothing. The challenge is
 * waited for at most 10 seconds. The shell carries out the effects (`browser/relay.ts`) and arms
 * one timer for `due`; there is no separate word that the proof was taken.
 */
import type { Purpose } from '../protocol/admission.ts'
import { readChallenge } from '../protocol/admission.ts'

/** How long a page waits for the relay's challenge, as the relay waits for its proof. */
export const CHALLENGE_MS = 10_000

export type AdmissionFailure =
  /** The relay refused the ticket; `retryAfter` is what it asked to wait (s), when it did. */
  | {
      readonly why: 'ticket'
      readonly status: number
      readonly retryAfter: number | null
      /** The refusal was in the relay's own words (`core/failure.ts`). */
      readonly named: boolean
    }
  | { readonly why: 'no_challenge' }
  | { readonly why: 'closed'; readonly code: number; readonly reason: string }
  | { readonly why: 'timeout' }

export type Admission =
  | { readonly stage: 'idle' }
  | { readonly stage: 'ticket'; readonly attempt: number }
  | { readonly stage: 'challenge'; readonly attempt: number; readonly due: number }
  | { readonly stage: 'proving'; readonly attempt: number; readonly due: number }
  | { readonly stage: 'admitted'; readonly attempt: number }
  | { readonly stage: 'failed'; readonly attempt: number; readonly failure: AdmissionFailure }

export type AdmissionEvent =
  | { readonly kind: 'start'; readonly attempt: number; readonly purpose: Purpose }
  | { readonly kind: 'ticket'; readonly attempt: number; readonly ticket: string }
  | {
      readonly kind: 'refused'
      readonly attempt: number
      readonly status: number
      readonly retryAfter: number | null
      readonly named: boolean
    }
  | { readonly kind: 'frame'; readonly attempt: number; readonly text: string }
  | { readonly kind: 'signed'; readonly attempt: number; readonly proof: string }
  | {
      readonly kind: 'closed'
      readonly attempt: number
      readonly code: number
      readonly reason: string
    }
  | { readonly kind: 'due' }

export type AdmissionEffect =
  | { readonly kind: 'ask_ticket'; readonly attempt: number; readonly purpose: Purpose }
  | { readonly kind: 'open'; readonly attempt: number; readonly ticket: string }
  | { readonly kind: 'sign'; readonly attempt: number; readonly challenge: Uint8Array }
  | { readonly kind: 'send'; readonly attempt: number; readonly text: string }
  | { readonly kind: 'close'; readonly attempt: number }

export interface Step {
  readonly state: Admission
  readonly effects: readonly AdmissionEffect[]
}

export const IDLE: Admission = { stage: 'idle' }

const stay = (state: Admission): Step => ({ state, effects: [] })

/** Whether `state` is attempt `attempt` at one of `stages`. */
function at(state: Admission, attempt: number, stages: ReadonlySet<Admission['stage']>): boolean {
  return stages.has(state.stage) && 'attempt' in state && state.attempt === attempt
}

const OPEN = new Set<Admission['stage']>(['ticket', 'challenge', 'proving', 'admitted'])
const TICKET = new Set<Admission['stage']>(['ticket'])
const CHALLENGE = new Set<Admission['stage']>(['challenge'])
const PROVING = new Set<Admission['stage']>(['proving'])
const SOCKET = new Set<Admission['stage']>(['challenge', 'proving', 'admitted'])

function failed(attempt: number, failure: AdmissionFailure, close: boolean): Step {
  return {
    state: { stage: 'failed', attempt, failure },
    effects: close ? [{ kind: 'close', attempt }] : [],
  }
}

type On = {
  readonly [K in AdmissionEvent['kind']]: (
    state: Admission,
    event: Extract<AdmissionEvent, { kind: K }>,
    now: number,
  ) => Step
}

const ON: On = {
  start: (state, { attempt, purpose }) => {
    // A new attempt replaces the one in flight: its socket, if any, is closed.
    const closing: AdmissionEffect[] =
      'attempt' in state && SOCKET.has(state.stage)
        ? [{ kind: 'close', attempt: state.attempt }]
        : []
    return {
      state: { stage: 'ticket', attempt },
      effects: [...closing, { kind: 'ask_ticket', attempt, purpose }],
    }
  },
  ticket: (state, { attempt, ticket }, now) =>
    at(state, attempt, TICKET)
      ? {
          state: { stage: 'challenge', attempt, due: now + CHALLENGE_MS },
          effects: [{ kind: 'open', attempt, ticket }],
        }
      : stay(state),
  refused: (state, { attempt, status, retryAfter, named }) =>
    at(state, attempt, TICKET)
      ? failed(attempt, { why: 'ticket', status, retryAfter, named }, false)
      : stay(state),
  frame: (state, { attempt, text }, now) => {
    if (!at(state, attempt, CHALLENGE)) return stay(state)
    const challenge = readChallenge(text)
    if (!challenge) return failed(attempt, { why: 'no_challenge' }, true)
    return {
      state: { stage: 'proving', attempt, due: now + CHALLENGE_MS },
      effects: [{ kind: 'sign', attempt, challenge }],
    }
  },
  signed: (state, { attempt, proof }) =>
    at(state, attempt, PROVING)
      ? { state: { stage: 'admitted', attempt }, effects: [{ kind: 'send', attempt, text: proof }] }
      : stay(state),
  closed: (state, { attempt, code, reason }) =>
    at(state, attempt, OPEN)
      ? failed(attempt, { why: 'closed', code, reason }, false)
      : stay(state),
  due: (state, _event, now) =>
    'due' in state && now >= state.due
      ? failed(state.attempt, { why: 'timeout' }, true)
      : stay(state),
}

export function step(state: Admission, event: AdmissionEvent, now: number): Step {
  const on = ON[event.kind] as (state: Admission, event: AdmissionEvent, now: number) => Step
  return on(state, event, now)
}

/** The moment the shell's one timer is armed for, or null. */
export const dueOf = (state: Admission): number | null => ('due' in state ? state.due : null)
