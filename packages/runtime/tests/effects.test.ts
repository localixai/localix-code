/**
 * Every effect the core can return is carried out: one sample of each kind in `EFFECT_KINDS`
 * reaches the port that owns it, through the typed table and `runEffect`, and a `read` always
 * answers with a `file` event, null for a file that is not there; a `write` with `written`.
 */
import { describe, expect, test } from 'bun:test'

import { sessionId, viewId } from '@localix-code/contracts'
import type { Effect, EffectKind, HostEvent } from '@localix-code/core'
import { EFFECT_KINDS } from '@localix-code/core'

import type { EffectPorts } from '../src/handlers.ts'
import { effectHandlers } from '../src/handlers.ts'
import { runEffect } from '../src/registry.ts'

const CHAT = sessionId('s1')
if (CHAT === null) throw new Error('session id')

const SAMPLES: { readonly [K in EffectKind]: Extract<Effect, { readonly kind: K }> } = {
  spawn: { kind: 'spawn' },
  prepare: { kind: 'prepare' },
  kill: { kind: 'kill' },
  call: { kind: 'call', call: 3, method: 'session/list', params: {} },
  abandon: { kind: 'abandon', call: 3 },
  tell: { kind: 'tell', method: 'session/cancel', params: { sessionId: 's1' } },
  reply: { kind: 'reply', ask: 41, result: { outcome: { outcome: 'cancelled' } } },
  post: { kind: 'post', view: viewId('sidebar'), message: { type: 'focus' } },
  timer: { kind: 'timer', at: 42 },
  read: { kind: 'read', request: 7, path: '/no/such/file/anywhere' },
  diff: { kind: 'diff', path: '/w/a.ts', title: 'Edit', before: 'a', after: 'b' },
  changes: {
    kind: 'changes',
    title: 'Turn',
    files: [{ path: '/w/a.ts', before: 'a', after: 'b' }],
  },
  write: { kind: 'write', request: 9, path: '/w/a.ts', expected: 'b', text: 'a' },
  folder: { kind: 'folder', folder: '/code/shop' },
  notify: { kind: 'notify', level: 'warning', text: 'A question waits', session: CHAT },
  status: {
    kind: 'status',
    status: {
      phase: 'ready',
      settled: false,
      running: 1,
      waiting: 0,
      background: 0,
      limit: null,
      plans: [],
    },
  },
  served: { kind: 'served', key: 'new-1', chat: CHAT },
  persist: { kind: 'persist', persisted: { routes: {}, open: [] } },
  log: { kind: 'log', level: 'info', text: 'hello' },
  refused: { kind: 'refused', method: 'session/new', code: -32602 },
}

function recordingPorts(): { ports: EffectPorts; calls: string[]; events: HostEvent[] } {
  const calls: string[] = []
  const events: HostEvent[] = []
  const mark = (name: string) => () => {
    calls.push(name)
  }
  const ports: EffectPorts = {
    feed: (event) => {
      events.push(event)
    },
    daemon: {
      start: async () => mark('spawn')(),
      stop: async () => mark('kill')(),
      prepare: mark('prepare'),
    },
    link: {
      call: mark('call'),
      abandon: mark('abandon'),
      tell: mark('tell'),
      reply: mark('reply'),
    },
    post: mark('post'),
    read: async () => null,
    timer: mark('timer'),
    diff: async () => mark('diff')(),
    changes: async () => mark('changes')(),
    write: async () => {
      mark('write')()
      return true
    },
    folder: mark('folder'),
    notify: mark('notify'),
    status: mark('status'),
    served: mark('served'),
    persist: mark('persist'),
    log: { debug: mark('log'), info: mark('log'), warn: mark('log'), error: mark('log') },
    refused: mark('refused'),
  }
  return { ports, calls, events }
}

describe('effect table', () => {
  test('a sample for every kind the core declares', () => {
    expect(Object.keys(SAMPLES).toSorted()).toEqual([...EFFECT_KINDS].toSorted())
  })

  for (const kind of EFFECT_KINDS) {
    test(`${kind} reaches its port`, async () => {
      const { ports, calls, events } = recordingPorts()
      runEffect(effectHandlers(ports), SAMPLES[kind])
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(kind === 'read' ? events.map((event) => event.kind) : calls).toEqual([
        kind === 'read' ? 'file' : kind,
      ])
    })
  }

  test('a write answers written with its request number, not ok when it threw', async () => {
    const { ports, events } = recordingPorts()
    runEffect(effectHandlers(ports), SAMPLES.write)
    runEffect(
      effectHandlers({
        ...ports,
        write: async () => {
          throw new Error('gone')
        },
      }),
      { ...SAMPLES.write, request: 10 },
    )
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(events).toEqual([
      { kind: 'written', request: 9, ok: true },
      { kind: 'written', request: 10, ok: false },
    ])
  })

  test('a diff for a host with no diff view is logged as refused, never shown or dropped', async () => {
    const { ports, calls } = recordingPorts()
    const { diff: _diff, changes: _changes, ...without } = ports
    runEffect(effectHandlers(without), SAMPLES.diff)
    runEffect(effectHandlers(without), SAMPLES.changes)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(calls).toEqual(['log', 'log'])
  })

  test('a folder for a host that keeps its own is logged, the folders left as they are', () => {
    const { ports, calls } = recordingPorts()
    const { folder: _folder, ...without } = ports
    runEffect(effectHandlers(without), SAMPLES.folder)
    expect(calls).toEqual(['log'])
  })

  test('a read of a missing file answers null with its request number', async () => {
    const { ports, events } = recordingPorts()
    runEffect(effectHandlers(ports), SAMPLES.read)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(events).toEqual([{ kind: 'file', request: 7, text: null }])
  })

  test('a read the host cannot make answers null, not an error', async () => {
    const { ports, events } = recordingPorts()
    const failing: EffectPorts = { ...ports, read: () => Promise.reject(new Error('EACCES')) }
    runEffect(effectHandlers(failing), SAMPLES.read)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(events).toEqual([{ kind: 'file', request: 7, text: null }])
  })
})
