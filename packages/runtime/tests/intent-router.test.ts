/**
 * Where each page intent goes: the host's own (`HOST_HANDLED`) to the host, every other one of
 * `INTENTS` to the core unchanged, with the page it came from.
 */
import { describe, expect, test } from 'bun:test'

import type { CoreIntent, Intent, ViewId } from '@localix-code/contracts'
import { decodeIntent, INTENTS, promptKey, sessionId, viewId } from '@localix-code/contracts'

import type { HostIntents } from '../src/intent-router.ts'
import {
  HOST_HANDLED,
  HOST_REQUIRED,
  hostAbilities,
  intentHandlers,
  routeIntent,
} from '../src/intent-router.ts'

function setup() {
  const host: string[] = []
  const core: { view: ViewId; intent: CoreIntent }[] = []
  const intents = Object.fromEntries(
    HOST_HANDLED.map((name) => [
      name,
      () => {
        host.push(name)
      },
    ]),
  ) as unknown as HostIntents
  const handlers = intentHandlers(intents, (view, intent) => core.push({ view, intent }))
  return { handlers, host, core }
}

describe('intent router', () => {
  const view = viewId('sidebar')
  if (view === null) throw new Error('view id')

  test('the host answers its own intents', () => {
    const { handlers, host, core } = setup()
    const s = sessionId('s1')
    const key = promptKey('k')
    const samples: Intent[] = [
      { type: 'ready' },
      { type: 'mentions', query: 1, text: 'a', scope: null },
      { type: 'links', base: null, candidates: ['a.ts'] },
      { type: 'attach' },
      { type: 'attach.file', name: 'spec.pdf', data: 'JVBERi0=' },
      { type: 'attach.cancel', id: 'a1' },
      { type: 'context.pick' },
      ...(s === null || key === null
        ? []
        : [{ type: 'prompt' as const, session: s, key, parts: [] }]),
      { type: 'session.new', harness: null, cwd: null, prompt: null, model: null },
      { type: 'file.open', path: '/a', lines: { start: 3, end: 3 }, side: false },
      { type: 'file.reveal', path: '/a' },
      { type: 'ref.show', ref: { kind: 'terminal', terminal: 'zsh' } },
      { type: 'image.open', mime: 'image/png', data: 'AAA', name: null },
      { type: 'text.show', title: 'Problems', text: 'a.ts:1:1 error' },
      { type: 'code.insert', text: 'x' },
      { type: 'code.file', text: 'x', language: 'ts' },
      { type: 'code.terminal', text: 'ls' },
      { type: 'copy', text: 'x' },
      ...(s === null ? [] : [{ type: 'session.pop' as const, id: s }]),
      { type: 'chat.pop' as const },
      { type: 'pick' as const, request: 1, what: 'folder' as const, session: null, option: null },
      { type: 'daemon', action: 'retry' as const },
      { type: 'problems.fix' as const },
      { type: 'changes.review' as const },
      { type: 'branch.pick' as const, at: { x: 0, y: 0 } },
      { type: 'changes.show' as const },
      { type: 'folder.open' as const },
    ]
    for (const intent of samples) routeIntent(handlers, view, intent)
    expect(host.toSorted()).toEqual(HOST_HANDLED.toSorted())
    expect(core).toEqual([])
  })

  test('every other intent goes to the core with its page', () => {
    const { handlers, host, core } = setup()
    for (const raw of [
      { type: 'cancel', session: 's1' },
      { type: 'model.favorite', value: 'opus', on: true },
    ]) {
      const intent = decodeIntent(raw)
      if (intent === null) throw new Error('decode')
      routeIntent(handlers, view, intent)
    }
    expect(core).toEqual([
      { view, intent: { type: 'cancel', session: 's1' } as CoreIntent },
      { view, intent: { type: 'model.favorite', value: 'opus', on: true } },
    ])
    expect(host).toEqual([])
  })

  test('the table has an entry for every intent and no other', () => {
    expect(Object.keys(setup().handlers).toSorted()).toEqual([...INTENTS].toSorted())
  })
})

describe('what a host does', () => {
  const view = viewId('sidebar')
  if (view === null) throw new Error('view id')

  test('the optional intents a host leaves out are not offered, and posting one goes nowhere', () => {
    const asked: string[] = []
    const required = Object.fromEntries(
      HOST_REQUIRED.map((name) => [name, () => asked.push(name)]),
    ) as unknown as HostIntents
    const host: HostIntents = { ...required, 'folder.open': () => asked.push('folder.open') }
    const core: CoreIntent[] = []
    const handlers = intentHandlers(host, (_view, intent) => core.push(intent))
    const seen = hostAbilities({ answers: host, readers: { log: () => undefined }, ports: {} })
    expect(seen.intents).toEqual(['folder.open'])
    routeIntent(handlers, view, { type: 'folder.open' })
    routeIntent(handlers, view, { type: 'problems.fix' })
    expect(asked).toEqual(['folder.open'])
    expect(core).toEqual([])
  })

  test('the kinds of context offered are those the host has a reader for', () => {
    const host = Object.fromEntries(
      HOST_REQUIRED.map((name) => [name, () => undefined]),
    ) as unknown as HostIntents
    const read = { log: () => undefined, terminal: async () => 'ok' }
    expect(hostAbilities({ answers: host, readers: read, ports: {} }).context).toEqual([
      'file',
      'folder',
      'terminal',
      'session',
    ])
  })

  test('a diff is offered only by a host that can show one', () => {
    const host = Object.fromEntries(
      HOST_REQUIRED.map((name) => [name, () => undefined]),
    ) as unknown as HostIntents
    const readers = { log: () => undefined }
    const none = hostAbilities({ answers: host, readers, ports: {} })
    expect(none.intents).toEqual([])
    const one = hostAbilities({ answers: host, readers, ports: { diff: async () => undefined } })
    expect(one.intents).toEqual(['diff.open'])
    const both = hostAbilities({
      answers: host,
      readers,
      ports: { diff: async () => undefined, changes: async () => undefined },
    })
    expect(both.intents).toEqual(['diff.open', 'changes.open'])
  })
})
