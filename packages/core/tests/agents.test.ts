/**
 * The agents panel's wire: the registry's list asked for and read, an agent added (the new list
 * of harnesses taken, its catalog mark kept true) or refused, one change at a time, a harness
 * signed in by its way and its state said back, unasked too, and the daemon's steps as it makes
 * harnesses ready.
 */
import { describe, expect, test } from 'bun:test'

import type { PrepStep } from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'

import { Driver, must, plain } from './support/driver.ts'
import { GRANT } from './support/fixtures.ts'

const OTHER = must(harnessId('other-agent'))
const CLAUDE = must(harnessId('claude-acp'))
const CODEX = must(harnessId('codex-acp'))

const AVAILABLE = {
  agents: [
    {
      id: 'other-agent',
      name: 'Other Agent',
      version: '1.2.0',
      description: 'Another agent',
      install: 'npm package, SHA-512 checked, run with node',
      added: false,
    },
    {
      id: 'far-agent',
      name: 'Far Agent',
      version: '0.1.0',
      unavailable: 'only a Python package (uvx)',
      added: false,
    },
  ],
}

const ADDED = {
  harnesses: [
    { id: 'claude-acp', name: 'Claude Code', source: 'installed', state: 'ready' },
    {
      id: 'other-agent',
      name: 'Other Agent',
      source: 'installed',
      state: 'ready',
      authMethods: [
        { id: 'browser', name: 'Sign in with a browser', kind: 'agent' },
        { id: 'own-login', name: 'In a terminal', kind: 'terminal' },
        { id: 'someday', name: 'Someday', kind: 'future-kind' },
      ],
    },
  ],
  changed: ['other-agent'],
  notes: ['It drives a CLI you install and sign in to.'],
}

/** One `harnesses/preparing` of an install step in `state`; every step has ended unless running. */
const step = (state: string, error?: string) => ({
  jsonrpc: '2.0',
  method: '_ai.localix/harnesses/preparing',
  params: {
    steps: [{ kind: 'install', harness: 'other-agent', state, ...(error ? { error } : {}) }],
    done: state === 'done' || state === 'failed',
  },
})

/** What a step says of its download. */
const bytesOf = (each: PrepStep) => [each.received, each.size]

function catalogued(): Driver {
  const driver = new Driver().ready()
  driver.intent({ type: 'agents.catalog' })
  driver.answer('_ai.localix/harnesses/available', AVAILABLE)
  return driver
}

describe('the agents panel', () => {
  test('the registry is asked for and each agent read, one that cannot run with why', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'agents.catalog' })
    expect(driver.view.agents.catalog).toBe('loading')
    driver.answer('_ai.localix/harnesses/available', AVAILABLE)
    expect(driver.view.agents.catalog).toBe('ready')
    expect(
      plain(driver.view.agents.available.map((agent) => [agent.id, agent.unavailable])),
    ).toEqual([
      ['other-agent', null],
      ['far-agent', 'only a Python package (uvx)'],
    ])
  })

  test('a daemon older than the panel says to update it', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'agents.catalog' })
    driver.fail('_ai.localix/harnesses/available', -32601, 'Method not found')
    expect(driver.view.agents.catalogError).toBe(
      'Update localixd to 0.3.0 or later to add agents here.',
    )
  })

  test('a registry that cannot be fetched says why', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'agents.catalog' })
    driver.fail('_ai.localix/harnesses/available', -32603, 'the registry could not be fetched')
    expect(driver.view.agents.catalog).toBe('failed')
    expect(driver.view.agents.catalogError).toBe('the registry could not be fetched')
  })

  test('a failure with only the protocol’s bare word says what is true in plain words', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'agents.catalog' })
    driver.fail('_ai.localix/harnesses/available', -32603, 'Internal error')
    expect(driver.view.agents.catalogError).toBe(
      'The ACP registry could not be read. An agent can still be added by its command.',
    )
    // Where the command itself would be refused, it is not said.
    const access = { device: 'web-1', name: 'Web', decisions: { ...GRANT, 'mcp.local': 'deny' } }
    driver.line({ jsonrpc: '2.0', method: '_ai.localix/access/changed', params: { access } })
    driver.intent({ type: 'agents.catalog' })
    driver.fail('_ai.localix/harnesses/available', -32603, 'Internal error')
    expect(driver.view.agents.catalogError).toBe('The ACP registry could not be read.')
  })
})

describe('the agents panel, adding', () => {
  test('an agent added: the new harnesses taken, its mark and notes kept, nothing busy', () => {
    const driver = catalogued()
    driver.intent({ type: 'agent.add', id: OTHER, force: false })
    expect(driver.last('_ai.localix/harnesses/add')?.params).toEqual({
      id: 'other-agent',
      force: false,
    })
    expect(plain(driver.view.agents.busy)).toEqual({ 'other-agent': 'add' })
    driver.answer('_ai.localix/harnesses/add', ADDED)
    expect(driver.view.agents.busy).toEqual({})
    expect(driver.view.connection.harnesses.map((harness) => harness.id)).toContain(OTHER)
    expect(driver.view.agents.available.find((agent) => agent.id === OTHER)?.added).toBe(true)
    expect(driver.view.agents.notes).toEqual(['It drives a CLI you install and sign in to.'])
    const added = driver.view.connection.harnesses.find((harness) => harness.id === OTHER)
    expect(plain(added?.signIn)).toEqual([
      { id: 'browser', name: 'Sign in with a browser', description: null, kind: 'agent' },
      { id: 'own-login', name: 'In a terminal', description: null, kind: 'terminal' },
      // A kind this client does not know is one it cannot start.
      { id: 'someday', name: 'Someday', description: null, kind: 'other' },
    ])
  })

  test('an agent added by its command: the daemon is given its name and words', () => {
    const driver = catalogued()
    const mine = must(harnessId('localix-cli'))
    driver.intent({ type: 'agent.define', id: mine, name: 'Localix CLI', argv: ['llx', 'acp'] })
    expect(driver.last('_ai.localix/harnesses/add')?.params).toEqual({
      id: 'localix-cli',
      force: false,
      command: { name: 'Localix CLI', argv: ['llx', 'acp'] },
    })
    expect(plain(driver.view.agents.busy)).toEqual({ 'localix-cli': 'add' })
  })

  test('one change at a time: a second while one runs is not sent', () => {
    const driver = catalogued()
    driver.intent({ type: 'agent.add', id: OTHER, force: false })
    driver.intent({ type: 'agent.remove', id: CLAUDE })
    expect(driver.count('_ai.localix/harnesses/remove')).toBe(0)
  })

  test('a refused change says why and frees the panel', () => {
    const driver = catalogued()
    driver.intent({ type: 'agent.add', id: OTHER, force: false })
    driver.fail('_ai.localix/harnesses/add', -32602, 'other-agent is added already')
    expect(driver.view.agents.busy).toEqual({})
    expect(plain(driver.view.agents.failed)).toEqual({
      id: 'other-agent',
      action: 'add',
      message: 'other-agent is added already',
    })
  })
})

describe('signing in and the daemon steps', () => {
  test('a harness signs in by its way, named in the meta, and its state is asked after', () => {
    const driver = catalogued()
    driver.intent({ type: 'agent.signin', id: CLAUDE, method: 'browser' })
    expect(driver.last('auth/login')?.params).toEqual({
      methodId: 'browser',
      _meta: { 'ai.localix/harness': { id: 'claude-acp' } },
    })
    driver.answer('auth/login', {})
    expect(driver.last('auth/status')?.params).toEqual({
      _meta: { 'ai.localix/harness': { id: 'claude-acp' } },
    })
    driver.answer('auth/status', { state: 'authenticated' })
    expect(driver.view.agents.signedIn[CLAUDE]).toBe('authenticated')
  })

  test('what a harness says of its sign-in unasked is taken by the harness it names', () => {
    const driver = new Driver().ready()
    driver.line({
      jsonrpc: '2.0',
      method: 'auth/status_update',
      params: { state: 'unauthenticated', _meta: { 'ai.localix/harness': { id: 'claude-acp' } } },
    })
    expect(driver.view.agents.signedIn[CLAUDE]).toBe('unauthenticated')
  })

  test('a step that downloads says its bytes, and their size once the daemon knows it', () => {
    const driver = new Driver().ready()
    const told = (bytes: { received: number; size?: number }) => {
      const note = step('running')
      const steps = note.params.steps.map((each) => ({ ...each, ...bytes }))
      driver.line({ ...note, params: { ...note.params, steps } })
      return driver.view.agents.preparing.map(bytesOf)
    }
    expect(told({ received: 482_974 })).toEqual([[482_974, null]])
    expect(told({ received: 122_000_000, size: 245_000_000 })).toEqual([[122_000_000, 245_000_000]])
  })

  test('the daemon steps are shown while they run, a failed one kept once all ended', () => {
    const driver = new Driver().ready()
    driver.line(step('running'))
    expect(driver.view.agents.preparing.map((each) => each.state)).toEqual(['running'])
    driver.line(step('done'))
    expect(driver.view.agents.preparing).toEqual([])
    driver.line(step('failed', 'its digest did not match'))
    expect(driver.view.agents.preparing.map(bytesOf)).toEqual([[null, null]])
    expect(driver.view.agents.preparing.map((each) => each.error)).toEqual([
      'its digest did not match',
    ])
  })
})

describe('the accounts harnesses say they use', () => {
  test('the account a harness says it uses is kept: its plan, email and organization', () => {
    const driver = catalogued()
    driver.answer('auth/status', {
      state: 'authenticated',
      accounts: [
        { label: 'Claude Max', active: true, email: 'a@example.com', organization: 'Example' },
        { label: 'Old key', active: false },
        { email: 'no label' },
      ],
    })
    expect(driver.view.agents.signedIn[CODEX]).toBe('authenticated')
    expect(driver.view.agents.accounts[CODEX]).toEqual([
      {
        label: 'Claude Max',
        active: true,
        email: 'a@example.com',
        organization: 'Example',
        name: null,
      },
      { label: 'Old key', active: false, email: null, organization: null, name: null },
    ])
  })

  test('signed out, a harness has no account left', () => {
    const driver = new Driver().ready()
    driver.line({
      jsonrpc: '2.0',
      method: 'auth/status_update',
      params: {
        state: 'authenticated',
        accounts: [{ label: 'ChatGPT Plus' }],
        _meta: { 'ai.localix/harness': { id: 'codex-acp' } },
      },
    })
    expect(driver.view.agents.accounts[CODEX]?.[0]?.label).toBe('ChatGPT Plus')
    driver.line({
      jsonrpc: '2.0',
      method: 'auth/status_update',
      params: { state: 'unauthenticated', _meta: { 'ai.localix/harness': { id: 'codex-acp' } } },
    })
    expect(driver.view.agents.accounts[CODEX]).toEqual([])
  })

  test('the panel and the usage asked again ask every harness that runs for its account', () => {
    const driver = new Driver().ready()
    const asked = () =>
      driver
        .sent()
        .filter((message) => message.method === 'auth/status')
        .map((message) => JSON.stringify(message.params))
    const ready = asked().length
    driver.intent({ type: 'agents.catalog' })
    expect(asked().slice(ready)).toEqual([
      JSON.stringify({ _meta: { 'ai.localix/harness': { id: 'claude-acp' } } }),
      JSON.stringify({ _meta: { 'ai.localix/harness': { id: 'codex-acp' } } }),
    ])
    driver.intent({ type: 'usage.refresh' })
    expect(asked()).toHaveLength(ready + 4)
  })
})

describe('which harnesses remove takes', () => {
  test('the daemon says so, an older one only of the registry', () => {
    const driver = catalogued()
    driver.intent({ type: 'agent.add', id: OTHER, force: false })
    driver.answer('_ai.localix/harnesses/add', {
      harnesses: [
        { id: 'own-agent', name: 'Own', source: 'config', state: 'ready', removable: true },
        { id: 'kept', name: 'Kept', source: 'config', state: 'ready' },
        { id: 'found', name: 'Found', source: 'detected', state: 'ready' },
        { id: 'claude-acp', name: 'Claude Code', source: 'installed', state: 'ready' },
        { id: 'refused', name: 'Refused', source: 'installed', state: 'ready', removable: false },
      ],
      changed: [],
      notes: [],
    })
    const removable = Object.fromEntries(
      driver.view.connection.harnesses.map((harness) => [harness.id, harness.removable]),
    )
    expect(removable).toEqual({
      'own-agent': true,
      kept: false,
      found: false,
      'claude-acp': true,
      refused: false,
    })
  })
})
