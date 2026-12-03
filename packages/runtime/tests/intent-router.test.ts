/**
 * Where each page intent goes: the host's own (`HOST_HANDLED`) to the host, every other one of
 * `INTENTS` to the core unchanged, with the page it came from.
 */
import { describe, expect, test } from 'bun:test'

import type { CoreIntent, Intent, ViewId } from '@localix-code/contracts'
import { decodeIntent, INTENTS, promptKey, sessionId, viewId } from '@localix-code/contracts'

import type { HostIntents } from '../src/intent-router.ts'
import { HOST_HANDLED, intentHandlers, routeIntent } from '../src/intent-router.ts'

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
      { type: 'context.pick' },
      ...(s === null || key === null
        ? []
        : [{ type: 'prompt' as const, session: s, key, parts: [] }]),
      { type: 'session.new', harness: null, cwd: null, prompt: null },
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
      { type: 'model.favorite' as const, value: 'opus', on: true },
      { type: 'problems.fix' as const },
      { type: 'changes.review' as const },
      { type: 'folder.open' as const },
    ]
    for (const intent of samples) routeIntent(handlers, view, intent)
    expect(host).toEqual([...HOST_HANDLED])
    expect(core).toEqual([])
  })

  test('every other intent goes to the core with its page', () => {
    const { handlers, host, core } = setup()
    const intent = decodeIntent({ type: 'cancel', session: 's1' })
    if (intent === null) throw new Error('decode')
    routeIntent(handlers, view, intent)
    expect(core).toEqual([{ view, intent: { type: 'cancel', session: 's1' } as CoreIntent }])
    expect(host).toEqual([])
  })

  test('the table has an entry for every intent and no other', () => {
    expect(Object.keys(setup().handlers).toSorted()).toEqual([...INTENTS].toSorted())
  })
})
