/**
 * The servers of this phone as the page holds them: what the shell says is read at the edge and
 * anything else dropped; the list follows the shell's events; the window's way in waits while a
 * server starts, gives its port and token, and says why where there is none.
 */
import { describe, expect, test } from 'bun:test'

import type { ShellCalls } from '../src/host/platform/port.ts'

import { phoneHost } from '../src/host/phone/servers.ts'
import { openedOf, serverOf } from '../src/host/phone/server-wire.ts'

const INSTALLING = {
  id: 'ab12cd',
  name: 'This phone',
  agents: ['claude', 'cursor'],
  port: null,
  phase: 'installing',
  installed: false,
  versions: { ubuntu: '24.04.5' },
  job: {
    share: 4,
    steps: [
      { step: 'system', label: 'Linux', state: 'done' },
      { step: 'cli', label: 'Localix CLI', state: 'running', done: 0.5 },
      { step: 'gpu', label: 'Nope', state: 'waiting' },
    ],
  },
}

describe('what the shell says is read at the edge', () => {
  test('a server reads whole, its unknown steps dropped, what an older app kept passed over', () => {
    const server = serverOf(INSTALLING)
    expect(server).not.toHaveProperty('agents')
    expect(server?.job?.steps.map((step) => step.step)).toEqual(['system', 'cli'])
    expect(server?.job?.share).toBe(1)
    expect(server?.versions).toEqual({
      ubuntu: '24.04.5',
      node: null,
      localixd: null,
    })
  })

  test('a server without its id, name or a known phase is nothing', () => {
    expect(serverOf({ ...INSTALLING, phase: 'dreaming' })).toBeNull()
    expect(serverOf({ ...INSTALLING, id: 7 })).toBeNull()
    expect(serverOf(null)).toBeNull()
  })

  test('only a web address is opened', () => {
    expect(openedOf({ id: 'x', url: 'https://claude.ai/oauth' })).toBe('https://claude.ai/oauth')
    expect(openedOf({ id: 'x', url: 'file:///etc/passwd' })).toBeNull()
  })
})

/** A shell that answers from `answers` and is told events by `tell`. */
function shell(answers: Readonly<Record<string, unknown>>) {
  const heard = new Map<string, (payload: unknown) => void>()
  const asked: string[] = []
  const calls: ShellCalls = {
    invoke: async (command) => {
      asked.push(command)
      return answers[command]
    },
    listen: async (event, hears) => {
      heard.set(event, hears)
      return () => heard.delete(event)
    },
  }
  return { calls, asked, tell: (event: string, payload: unknown) => heard.get(event)?.(payload) }
}

const quiet = () => undefined

test('the window waits while a server starts, then is given its port and token', async () => {
  const given = { port: 40123, token: 'lxd_1' }
  const { calls, asked, tell } = shell({ list: [INSTALLING], endpoint: given })
  const servers = await phoneHost(calls, quiet)
  const way = servers.ready('ab12cd')
  expect(asked).not.toContain('endpoint')
  tell('servers://changed', { ...INSTALLING, phase: 'starting' })
  expect(asked).not.toContain('endpoint')
  tell('servers://changed', { ...INSTALLING, phase: 'running', installed: true })
  expect(await way).toEqual(given)
})

test('a server at rest or gone says why there is no way in', async () => {
  const failed = { ...INSTALLING, phase: 'failed', why: 'out of memory' }
  const { calls, tell } = shell({ list: [failed] })
  const servers = await phoneHost(calls, quiet)
  expect(servers.ready('ab12cd')).rejects.toThrow('out of memory')
  expect(servers.ready('ffffff')).rejects.toThrow('This server was removed.')
  tell('servers://changed', { ...INSTALLING, phase: 'stopped' })
  expect(servers.ready('ab12cd')).rejects.toThrow('The server is stopped.')
})

test('a removed server leaves the list, and what it freed is said', async () => {
  const { calls } = shell({ list: [INSTALLING], remove: 1_200 })
  const servers = await phoneHost(calls, quiet)
  expect(await servers.remove('ab12cd')).toBe(1_200)
  expect(servers.snapshot()).toEqual([])
})
