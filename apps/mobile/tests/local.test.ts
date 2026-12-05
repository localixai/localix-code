/**
 * The servers this phone runs for itself, as the page holds them: what the app's shell says is
 * read at the edge (a server, its steps, a sign-in, an address to open) and anything else dropped;
 * the list follows the shell's events; the chat's way in starts a stopped server, waits while it is
 * set up and gives its port and token, and does not start one the person stopped; and the saved
 * connections follow the servers.
 */
import { describe, expect, test } from 'bun:test'

import { addConnection, localConnection, readConnections, syncLocal } from '../src/connections.ts'
import type { Shell } from '../src/local.ts'
import { createLocal, megabytes } from '../src/local.ts'
import { catalogOf, openedOf, serverOf, signInOf } from '../src/local-wire.ts'
import type { Shelf } from '../src/settings.ts'

const installing = {
  id: 'ab12cd',
  name: 'This phone',
  agents: ['claude', 'llx', 'cursor'],
  port: null,
  phase: 'installing',
  installed: false,
  job: {
    share: 0.31,
    steps: [
      { step: 'ubuntu', label: 'Ubuntu 24.04', state: 'done' },
      { step: 'node', label: 'Node.js 26', state: 'running', done: 0.5, detail: 'Unpacking' },
      { step: 'agent', agent: 'claude', label: 'Claude Code', state: 'waiting' },
      { step: 'check', label: 'Agents ready', state: 'waiting' },
      { step: 'gpu', label: 'Nope', state: 'waiting' },
    ],
  },
}

describe('reading what the shell says', () => {
  test('a server reads whole, its unknown agents and steps dropped', () => {
    const server = serverOf(installing)
    expect(server?.agents).toEqual(['claude', 'llx'])
    expect(server?.job?.steps.map((step) => step.step)).toEqual([
      'ubuntu',
      'node',
      'agent',
      'check',
    ])
    expect(server?.job?.steps[1]?.done).toBe(0.5)
    expect(server?.job?.steps[2]?.agent).toBe('claude')
    expect(server?.job?.share).toBe(0.31)
  })

  test('a later server copies the prepared system with real progress', () => {
    const server = serverOf({
      ...installing,
      job: {
        share: 0.1,
        steps: [
          {
            step: 'copy',
            label: 'Prepared system',
            state: 'running',
            done: 0.4,
            detail: 'Copying 200 of 500 MB',
          },
          { step: 'setup', label: 'Settings and access', state: 'waiting' },
        ],
      },
    })
    expect(server?.job?.steps.map((step) => step.step)).toEqual(['copy', 'setup'])
    expect(server?.job?.steps[0]?.done).toBe(0.4)
    expect(server?.job?.steps[0]?.detail).toBe('Copying 200 of 500 MB')
  })

  test('a server without its id, name or a known phase is nothing', () => {
    expect(serverOf({ ...installing, phase: 'dreaming' })).toBeNull()
    expect(serverOf({ ...installing, id: 7 })).toBeNull()
    expect(serverOf(null)).toBeNull()
  })

  test('a failed step keeps why, a share is bounded', () => {
    const server = serverOf({
      ...installing,
      phase: 'failed',
      why: 'no space left',
      job: { share: 4, steps: [{ step: 'start', label: 'Start', state: 'failed', why: 'port' }] },
    })
    expect(server?.why).toBe('no space left')
    expect(server?.job?.share).toBe(1)
    expect(server?.job?.steps[0]?.why).toBe('port')
  })

  test('only a web address is opened, and a sign-in keeps its lines', () => {
    expect(openedOf({ id: 'a', url: 'https://claude.ai/oauth' })).toEqual({
      id: 'a',
      url: 'https://claude.ai/oauth',
    })
    expect(openedOf({ id: 'a', url: 'file:///etc/passwd' })).toBeNull()
    expect(signInOf({ id: 'a', lines: ['Open', 3], ended: null })).toEqual({
      id: 'a',
      lines: ['Open'],
      ended: null,
    })
  })

  test('the catalog lists the agents and keys offered', () => {
    const catalog = catalogOf({
      base: 99_892_478,
      agents: [{ id: 'claude', label: 'Claude Code', megabytes: 70 }, { id: 'x' }],
      keys: [['ANTHROPIC_API_KEY', 'Anthropic API key']],
    })
    expect(catalog?.agents).toEqual([{ id: 'claude', label: 'Claude Code', megabytes: 70 }])
    expect(catalog?.keys).toEqual([{ name: 'ANTHROPIC_API_KEY', label: 'Anthropic API key' }])
    expect(megabytes(catalog?.base ?? 0)).toBe('100 MB')
  })
})

/** A shell that answers from a table and lets a test say its events. */
function fakeShell(answers: Record<string, unknown>) {
  const heard = new Map<string, (payload: unknown) => void>()
  const calls: string[] = []
  const shell: Shell = {
    invoke: async (command) => {
      calls.push(command)
      return answers[command]
    },
    listen: async (event, hear) => {
      heard.set(event, hear)
      return () => undefined
    },
  }
  const say = (event: string, payload: unknown) => heard.get(event)?.(payload)
  return { shell, say, calls }
}

const stopped = { ...installing, phase: 'stopped', job: null, installed: true, port: 41000 }

describe('the list and the way in', () => {
  test('the list follows the events', async () => {
    const { shell, say } = fakeShell({ local_servers: [stopped] })
    const local = createLocal(shell)
    await local.load()
    expect(local.snapshot().servers.map((s) => s.phase)).toEqual(['stopped'])
    say('local://server', installing)
    expect(local.snapshot().servers.map((s) => s.phase)).toEqual(['installing'])
    say('local://server', { ...installing, id: 'ff00ff', name: 'Second' })
    expect(local.snapshot().servers).toHaveLength(2)
  })

  test('ready starts a stopped server and waits until it runs', async () => {
    const { shell, say, calls } = fakeShell({
      local_servers: [stopped],
      local_start: { ...stopped, phase: 'installing' },
      local_endpoint: { port: 41000, token: 'lxd_t' },
    })
    const local = createLocal(shell)
    await local.load()
    const ready = local.ready('ab12cd')
    await Promise.resolve()
    say('local://server', { ...stopped, phase: 'starting' })
    say('local://server', { ...stopped, phase: 'running' })
    expect(await ready).toEqual({ port: 41000, token: 'lxd_t' })
    expect(calls).toContain('local_start')
  })

  test('ready says why a server failed', async () => {
    const { shell } = fakeShell({
      local_servers: [{ ...stopped, phase: 'failed', why: 'offline' }],
    })
    const local = createLocal(shell)
    await local.load()
    expect(local.ready('ab12cd')).rejects.toThrow('offline')
  })

  test('a server the person stopped is not started again by the chat', async () => {
    const { shell, calls } = fakeShell({ local_servers: [stopped] })
    const local = createLocal(shell)
    await local.load()
    await local.stop('ab12cd')
    let settled = false
    void local.ready('ab12cd').finally(() => (settled = true))
    await Promise.resolve()
    expect(settled).toBe(false)
    expect(calls).not.toContain('local_start')
  })

  test('a server stopped from its notification is not started again either', async () => {
    const { shell, say, calls } = fakeShell({
      local_servers: [{ ...stopped, phase: 'running' }],
      local_endpoint: { port: 41000, token: 'lxd_t' },
    })
    const local = createLocal(shell)
    await local.load()
    say('local://server', { ...stopped, phase: 'stopping' })
    say('local://server', stopped)
    const ready = local.ready('ab12cd')
    expect(calls).not.toContain('local_start')
    // The chat waits quietly; the person's Start brings it in.
    say('local://server', { ...stopped, phase: 'running' })
    expect(await ready).toEqual({ port: 41000, token: 'lxd_t' })
  })
})

function shelf(): Shelf {
  const kept = new Map<string, string>()
  return {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, value),
  }
}

describe('the saved connections follow the servers', () => {
  test('each server has one connection, named as it is; a removed one has none', () => {
    const saved = shelf()
    addConnection(saved, { name: 'Mac', port: 7787, token: 'lxd_m', folder: '/Users/me' })
    syncLocal(saved, [{ id: 'ab12cd', name: 'This phone' }])
    const once = readConnections(saved).all
    expect(once.map((c) => [c.name, c.local ?? null])).toEqual([
      ['Mac', null],
      ['This phone', 'ab12cd'],
    ])
    expect(once[1]?.folder).toBe('/root')
    syncLocal(saved, [{ id: 'ab12cd', name: 'Pocket' }])
    expect(readConnections(saved).all.map((c) => c.name)).toEqual(['Mac', 'Pocket'])
    syncLocal(saved, [])
    expect(readConnections(saved).all.map((c) => c.name)).toEqual(['Mac'])
    expect(readConnections(saved).current?.name).toBe('Mac')
  })
  test('a server of this phone is one connection, however often it is added', () => {
    const saved = shelf()
    const server = { id: 'ab12cd', name: 'This phone' }
    syncLocal(saved, [server])
    // The setup adds the server it made while the list of servers brings it too.
    const opened = addConnection(saved, localConnection(server))
    expect(readConnections(saved).all.length).toBe(1)
    expect(readConnections(saved).current?.id).toBe(opened.id)
    syncLocal(saved, [server])
    expect(readConnections(saved).all.length).toBe(1)
  })

  test('copies an older version kept of one server become one, its first', () => {
    const saved = shelf()
    const server = { id: 'ab12cd', name: 'This phone' }
    const copy = { name: 'This phone', port: 0, token: '', folder: '/root', local: 'ab12cd' }
    saved.setItem(
      'localix.mobile.daemons',
      JSON.stringify({
        current: 'b',
        all: [
          { ...copy, id: 'a' },
          { ...copy, id: 'b' },
        ],
      }),
    )
    syncLocal(saved, [server])
    expect(readConnections(saved).all.map((c) => c.id)).toEqual(['a'])
    expect(readConnections(saved).current?.id).toBe('a')
  })
})
