/**
 * Whether a computer needs its first agent, read from what is true now: a new one does, one with a
 * chat, an agent that takes a message or a Not Now does not, and what is not known yet waits.
 */
import type { HarnessView, SignInState } from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'
import { expect, test } from 'bun:test'

import type { NeedFacts } from '../src/first-run/agent-need.ts'
import { agentNeed, FIRST_AGENT_FLAG, readyAgent } from '../src/first-run/agent-need.ts'
import { firstRows, SHOWN_FIRST } from '../src/first-run/agent-rows.ts'

const id = (raw: string) =>
  harnessId(raw) ??
  (() => {
    throw new Error(raw)
  })()
const CLI = id('localix-cli')

const harness = (raw: string, state = 'ready'): HarnessView => ({
  id: id(raw),
  name: raw,
  state,
  icon: null,
  source: 'installed',
  removable: true,
  signIn: [],
})

const facts = (
  signedIn: SignInState | null,
  over: Partial<NeedFacts> = {},
  harnesses = [harness('localix-cli')],
): NeedFacts => ({
  connection: { ...EMPTY_STATE.connection, phase: 'ready', harnesses },
  agents: { ...EMPTY_STATE.agents, signedIn: signedIn === null ? {} : { [CLI]: signedIn } },
  sessions: [],
  listing: 'complete',
  flags: {},
  ...over,
})

test('a computer whose agents are all signed out, or that has none, needs one', () => {
  expect(agentNeed(facts('unauthenticated'))).toBe('choose')
  expect(agentNeed(facts(null, {}, []))).toBe('choose')
  expect(agentNeed(facts(null, {}, [harness('pi-acp', 'missing')]))).toBe('choose')
})

test('an agent that takes a message ends it, one that cannot say how it stands among them', () => {
  expect(agentNeed(facts('authenticated'))).toBe('none')
  expect(agentNeed(facts('not_required'))).toBe('none')
  const silent = facts('unknown')
  const told = { ...silent, agents: { ...silent.agents, cannotSay: [CLI] } }
  expect([agentNeed(told), readyAgent(told)]).toEqual(['none', CLI])
})

test('what is not known yet waits; an install under way is the choice going on', () => {
  expect(agentNeed(facts(null))).toBe('unsure')
  expect(agentNeed(facts('unauthenticated', { listing: 'loading' }))).toBe('unsure')
  const now = facts('unauthenticated')
  const adding = { ...now.agents, busy: { [id('codex-acp')]: 'add' as const } }
  expect(agentNeed({ ...now, agents: adding })).toBe('choose')
})

test('nobody is asked twice, nor one who may not add agents, nor before the computer answers', () => {
  expect(agentNeed(facts('unauthenticated', { flags: { [FIRST_AGENT_FLAG]: true } }))).toBe('none')
  expect(agentNeed(facts('unauthenticated', { flags: null }))).toBe('none')
  const now = facts('unauthenticated')
  const denied = { ...now.connection, denied: ['daemon.update'] }
  expect(agentNeed({ ...now, connection: denied })).toBe('none')
  expect(agentNeed({ ...now, connection: { ...now.connection, phase: 'starting' } })).toBe('none')
})

const listed = (raw: string, unavailable: string | null = null) => ({
  id: id(raw),
  name: raw,
  version: '1',
  description: 'About it',
  icon: null,
  install: 'npm',
  unavailable,
  added: false,
})

test('the rows keep the computer’s own order, each with what its agent lacks', () => {
  const available = ['localix-cli', 'claude-acp', 'pi-acp', 'opencode'].map((raw) => listed(raw))
  const rows = firstRows({ ...EMPTY_STATE.agents, available }, [
    harness('pi-acp', 'missing'),
    harness('localix-cli'),
    harness('mine'),
  ])
  expect(rows.map((row) => `${row.id} ${row.lacks}`)).toEqual([
    'localix-cli account',
    'claude-acp itself',
    'pi-acp program',
    'opencode itself',
    'mine account',
  ])
})

test('one that cannot be installed here is not offered first, and the rest is a step away', () => {
  const many = Array.from({ length: 9 }, (_, at) => listed(`agent-${at}`, at === 0 ? 'no' : null))
  const rows = firstRows({ ...EMPTY_STATE.agents, available: many }, [])
  expect(rows).toHaveLength(SHOWN_FIRST)
  expect(rows[0]?.id).toBe(id('agent-1'))
})
