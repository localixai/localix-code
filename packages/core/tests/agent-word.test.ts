/**
 * What the page knows of each agent's sign-in, so that its row always has a word and a way on:
 * the ways and the program a harness needs are asked of the daemon (`harnesses/list`) as the
 * connection is ready, again after a daemon restarted, and when the panel opens, since the
 * `initialize` answer names no ways; an agent that cannot say how it stands is marked so; an
 * agent's own sign-in it answered is followed by what it says after, or that it says nothing;
 * and one agent is asked again on the person's press.
 */
import { describe, expect, test } from 'bun:test'

import { harnessId } from '@localix-code/contracts'

import { Driver, must } from './support/driver.ts'
import { initResult, LIST_RESULT } from './support/fixtures.ts'

const CLAUDE = must(harnessId('claude-acp'))
const CODEX = must(harnessId('codex-acp'))

const LISTED = {
  harnesses: [
    {
      id: 'claude-acp',
      name: 'Claude Code',
      state: 'ready',
      authMethods: [{ id: 'claude-login', name: 'Claude Subscription', kind: 'terminal' }],
    },
    {
      id: 'codex-acp',
      name: 'Codex',
      state: 'missing',
      command: 'codex',
      install: 'npm i -g x',
      url: 'https://example.com/codex',
    },
    // One the device was not given in `initialize` stays out of its list.
    { id: 'hidden-agent', name: 'Hidden', state: 'ready' },
  ],
  preparing: { steps: [], done: true },
}

const statusOf = (driver: Driver) =>
  driver
    .sent()
    .filter((message) => message.method === 'auth/status')
    .map((message) => JSON.stringify(message.params))

describe('the ways an agent signs in by', () => {
  test('are asked of the daemon once the connection is ready, for the harnesses it gave', () => {
    const driver = new Driver().ready()
    expect(driver.count('_ai.localix/harnesses/list')).toBe(1)
    driver.answer('_ai.localix/harnesses/list', LISTED)
    const [claude, codex, ...rest] = driver.view.connection.harnesses
    expect(rest).toEqual([])
    expect(claude?.signIn.map((way) => way.id)).toEqual(['claude-login'])
    expect(codex).toMatchObject({
      state: 'missing',
      command: 'codex',
      install: 'npm i -g x',
      url: 'https://example.com/codex',
    })
  })

  test('a daemon that restarted is asked again, and every agent how it stands', () => {
    const driver = new Driver().ready()
    driver.answer('auth/status', { state: 'unauthenticated' })
    const before = statusOf(driver).length
    driver.event({ kind: 'spawned' })
    driver.answer('initialize', initResult())
    driver.answer('session/list', LIST_RESULT)
    expect(driver.count('_ai.localix/harnesses/list')).toBe(2)
    // Asking starts an agent not running, and a started agent tells its ways.
    expect(statusOf(driver).slice(before)).toEqual([
      JSON.stringify({ _meta: { 'ai.localix/harness': { id: 'claude-acp' } } }),
      JSON.stringify({ _meta: { 'ai.localix/harness': { id: 'codex-acp' } } }),
    ])
  })

  test('opening the panel asks for them too', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'agents.catalog' })
    expect(driver.count('_ai.localix/harnesses/list')).toBe(2)
  })

  test('one agent is asked again on the person’s press: its ways and how it stands', () => {
    const driver = new Driver().ready()
    const before = statusOf(driver).length
    driver.intent({ type: 'agent.check', id: CODEX })
    expect(driver.count('_ai.localix/harnesses/list')).toBe(2)
    expect(statusOf(driver).slice(before)).toEqual([
      JSON.stringify({ _meta: { 'ai.localix/harness': { id: 'codex-acp' } } }),
    ])
  })
})

describe('how an agent stands', () => {
  test('one that cannot say is marked so, until it says', () => {
    const driver = new Driver().ready()
    driver.fail('auth/status', -32601, 'Method not found')
    expect(driver.view.agents.cannotSay).toEqual([CODEX])
    driver.intent({ type: 'agent.check', id: CODEX })
    driver.answer('auth/status', { state: 'authenticated' })
    expect(driver.view.agents.cannotSay).toEqual([])
  })

  test('one that did not answer in time is asked again, and is no agent that cannot say', () => {
    const driver = new Driver().ready()
    const before = statusOf(driver).length
    driver.fail('auth/status', -32603, 'Internal error', 'the harness did not answer in time')
    expect(statusOf(driver).length).toBe(before + 1)
    expect(driver.view.agents.cannotSay).toEqual([])
    driver.answer('auth/status', { state: 'unauthenticated' })
    expect(driver.view.agents.signedIn[CODEX]).toBe('unauthenticated')
    expect(driver.view.agents.cannotSay).toEqual([])
  })

  test('one that does not know yet, as it starts, is asked again before it passes for silent', () => {
    const driver = new Driver().ready()
    const before = statusOf(driver).length
    driver.answer('auth/status', { state: 'unknown' })
    expect(statusOf(driver).length).toBe(before + 1)
    expect(driver.view.agents.cannotSay).toEqual([])
    for (let turn = 0; turn < 3; turn += 1) driver.answer('auth/status', { state: 'unknown' })
    expect(statusOf(driver).length).toBe(before + 3)
    expect(driver.view.agents.cannotSay).toEqual([CODEX])
  })

  test('one that never answers in time is asked a few times and no more', () => {
    const driver = new Driver().ready()
    const before = statusOf(driver).length
    for (let turn = 0; turn < 4; turn += 1)
      driver.fail('auth/status', -32603, 'Internal error', 'the harness did not answer in time')
    expect(statusOf(driver).length).toBe(before + 3)
    expect(driver.view.agents.cannotSay).toEqual([CODEX])
  })

  test('its own sign-in answered, what it says after is kept for its row', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'agent.signin', id: CLAUDE, method: 'browser' })
    driver.answer('auth/login', {})
    expect(driver.view.agents.signInEnded).toEqual({
      id: CLAUDE,
      method: 'browser',
      agent: 'asked',
    })
    driver.fail('auth/status', -32601, 'Method not found')
    expect(driver.view.agents.signInEnded).toEqual({
      id: CLAUDE,
      method: 'browser',
      agent: 'silent',
    })
    // Done puts it away; a new sign-in starts with none.
    driver.intent({ type: 'agent.signin.cancel', id: CLAUDE })
    expect(driver.view.agents.signInEnded).toBeNull()
  })

  test('an agent that still says it is signed out after its sign-in is said so', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'agent.signin', id: CLAUDE, method: 'browser' })
    driver.answer('auth/login', {})
    driver.answer('auth/status', { state: 'unauthenticated' })
    expect(driver.view.agents.signInEnded?.agent).toBe('said')
    driver.intent({ type: 'agent.signin', id: CLAUDE, method: 'browser' })
    expect(driver.view.agents.signInEnded).toBeNull()
  })
})

describe('the model picker opened', () => {
  test('asks the machine to check its agents again, once, and takes the list it answers', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'agents.refresh' })
    expect(driver.count('_ai.localix/harnesses/refresh')).toBe(1)
    const [first] = driver.view.connection.harnesses
    if (first === undefined) throw new Error('no harness')
    driver.answer('_ai.localix/harnesses/refresh', {
      harnesses: [{ id: first.id, name: first.name, state: 'missing' }],
      changed: [first.id],
    })
    expect(driver.view.connection.harnesses[0]?.state).toBe('missing')
  })
})
