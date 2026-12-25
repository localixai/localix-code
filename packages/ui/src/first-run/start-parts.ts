/**
 * How far a start has come, as the few parts a person knows it by: Linux, Localix, and the agent
 * they chose. The computer's own steps (`PhoneJob`, five and technical) and the agent's install
 * (`PrepStep`, in bytes) are read into them here, with one share of the whole, so the wait is one
 * ring whoever does the work. Pure.
 */
import type { AgentsView, HarnessId, PhoneServer, PhoneStep } from '@localix-code/contracts'

import { downloads, installShare, stepNow } from '../home/agent-install.tsx'

export interface StartPart {
  readonly id: string
  readonly name: string
  readonly at: 'waiting' | 'running' | 'done' | 'stopped'
  /** How much of it is done, 0 to 1; null while that is not known. */
  readonly share: number | null
  /** What it does now, in a few words. */
  readonly said: string | null
  /** Its share is moving by itself: a download of a known size. Else its end cannot be told. */
  readonly runs: boolean
}

/** How much of an agent is there once its download is, and once it only has to answer: the ring
 *  closes on its first answer and not before. */
const BROUGHT = 0.9
const STARTS = 0.95

/** What a part weighs in the whole, about as long as it takes: two are downloads. */
const WEIGHTS: Readonly<Record<string, number>> = { linux: 8, localix: 2, agent: 8 }

const AT: { readonly [S in PhoneStep['state']]: StartPart['at'] } = {
  waiting: 'waiting',
  running: 'running',
  done: 'done',
  failed: 'stopped',
}

/** Whether a step is the one a part stands at: at work, or stopped. */
const NOW: { readonly [S in PhoneStep['state']]: boolean } = {
  waiting: false,
  running: true,
  done: false,
  failed: true,
}

const DONE: { readonly [S in PhoneStep['state']]: boolean } = {
  waiting: false,
  running: false,
  done: true,
  failed: false,
}

/** The part that `steps` make up together: done once all are, stopped where one is. */
function joined(id: string, name: string, steps: readonly PhoneStep[]): StartPart {
  const now = steps.find((step) => NOW[step.state])
  const did = steps.filter((step) => DONE[step.state]).length
  const whole = steps.length > 0 && did === steps.length
  // Between two of its steps it is still at work, never waiting again.
  const under = did > 0 ? 'running' : 'waiting'
  return {
    id,
    name,
    at: whole ? 'done' : now === undefined ? under : AT[now.state],
    share: steps.length === 1 ? (now?.done ?? null) : did / Math.max(steps.length, 1),
    said: now?.detail ?? null,
    runs: now !== undefined && now.done !== null && AT[now.state] === 'running',
  }
}

const whole = (id: string, name: string): StartPart => ({
  id,
  name,
  at: 'done',
  share: 1,
  said: null,
  runs: false,
})

/** A phone server's setup as two parts: its Linux, and Localix in it. */
export function serverParts(server: PhoneServer | null): readonly StartPart[] {
  if (server?.phase === 'running') return [whole('linux', 'Linux'), whole('localix', 'Localix')]
  const steps = server?.job?.steps ?? []
  // At rest between two of its runs it tells no steps: what it was set up with is there.
  if (steps.length === 0 && server?.installed === true)
    return [whole('linux', 'Linux'), joined('localix', 'Localix', [])]
  const parts = [
    joined(
      'linux',
      'Linux',
      steps.filter((step) => step.step === 'system'),
    ),
    joined(
      'localix',
      'Localix',
      steps.filter((step) => step.step !== 'system'),
    ),
  ]
  if (server?.phase !== 'failed' || parts.some((part) => part.at === 'stopped')) return parts
  // One that stopped with no step saying so stopped at the first not done.
  const at = parts.findIndex((part) => part.at !== 'done')
  return parts.map((part, index) => (index === at ? { ...part, at: 'stopped' } : part))
}

/** The agent's install as a part; `here` once it is on the computer and has yet to answer. */
export function agentPart(on: {
  readonly name: string
  readonly here: boolean
  readonly failed: boolean
  /** The computer's agents; null while it does not answer yet. */
  readonly agents: AgentsView | null
  readonly id: HarnessId
}): StartPart {
  const { name, agents } = on
  const part = { id: 'agent', name, share: null, said: null, runs: false }
  // Its first start is a long one: the system checks a program it never ran.
  if (on.here) return { ...part, at: 'running', share: STARTS, said: 'Starting…' }
  if (on.failed) return { ...part, at: 'stopped' }
  if (agents === null) return { ...part, at: 'waiting' }
  // One install runs at a time, so the steps told are this one's.
  const steps = agents.preparing.filter((step) => step.harness === null || step.harness === on.id)
  const share = installShare(steps)
  return {
    ...part,
    at: 'running',
    share: share === null ? null : share * BROUGHT,
    said: stepNow(steps),
    runs: downloads(steps),
  }
}

/** How much of the whole is done, 0 to 1. */
export function shareOf(parts: readonly StartPart[]): number {
  const weigh = (part: StartPart): number => WEIGHTS[part.id] ?? 1
  const all = parts.reduce((sum, part) => sum + weigh(part), 0)
  const did = parts.reduce(
    (sum, part) => sum + weigh(part) * (part.at === 'done' ? 1 : (part.share ?? 0)),
    0,
  )
  return all === 0 ? 0 : did / all
}
