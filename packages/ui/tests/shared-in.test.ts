/**
 * What another app shared: its words and files go into a new chat's field and nothing is sent; a
 * file waits for the computer and one that did not go is said with why; words put into a chat
 * whose field is not on the screen wait in its draft, and a field on its way out takes none.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'

import type { Intent, ViewState } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'

import type { Signal } from '../src/host.tsx'
import { createPageStore } from '../src/page/store.ts'
import type { PageStore } from '../src/page/store.ts'
import { toastNow } from '../src/toast/store.ts'
import type { SharedIn } from '../src/workspace/shared-in.ts'
import { sharedWords, takeShared } from '../src/workspace/shared-in.ts'

const frame = globalThis.requestAnimationFrame
beforeAll(() => {
  globalThis.requestAnimationFrame = () => 1
})
afterAll(() => {
  globalThis.requestAnimationFrame = frame
})

const NOTHING: SharedIn = { subject: null, text: null, files: [], missed: [] }
const FILE = { name: 'plan.pdf', data: 'JVBERi0=' }

const toastShown = () => [toastNow()?.text, toastNow()?.detail]

function page(phase = 'ready') {
  const posted: Intent[] = []
  const real = createPageStore({ post: (one) => posted.push(one), saved: null, save: () => {} })
  const listeners = new Set<() => void>()
  let now = phase
  const store: PageStore = {
    ...real,
    snapshot: () => {
      const snap = real.snapshot()
      const connection = { ...snap.view.connection, phase: now }
      return { ...snap, view: { ...snap.view, connection } as ViewState }
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  const link = () => {
    now = 'ready'
    for (const listener of listeners) listener()
  }
  return { store, posted, link, draft: (key = 'draft') => store.host.readDraft(key) }
}

const S1 = sessionId('s1')
if (S1 === null) throw new Error('fixture id rejected')

test('a shared page is its title over its address, a title the text has said once', () => {
  expect(sharedWords({ subject: 'Docs', text: 'https://a.b/c' })).toBe('Docs\nhttps://a.b/c')
  expect(sharedWords({ subject: 'Docs', text: 'Docs https://a.b/c' })).toBe('Docs https://a.b/c')
  expect(sharedWords({ subject: null, text: ' hi ' })).toBe('hi')
  expect(sharedWords({ subject: 'Docs', text: null })).toBe('Docs')
})

test('shared words go into a new chat, after what is typed there, and nothing is sent', () => {
  const { store, posted, draft } = page()
  store.host.navigate({ kind: 'session', session: S1 })
  store.host.writeDraft('draft', { text: 'Look at this:', parts: [] })
  takeShared(store, { ...NOTHING, text: 'https://a.b/c' })
  expect(store.snapshot().route).toEqual({ kind: 'home' })
  expect(draft().text).toBe('Look at this:\nhttps://a.b/c')
  expect(draft('s1').text).toBe('')
  expect(posted.every((intent) => intent.type === 'route')).toBe(true)
})

test('a shared file waits for the computer, then is attached as any other', () => {
  const { store, posted, link } = page('starting')
  takeShared(store, { ...NOTHING, files: [FILE] }, () => () => undefined)
  expect(posted.some((intent) => intent.type === 'attach.file')).toBe(false)
  link()
  link()
  expect(posted.filter((intent) => intent.type === 'attach.file')).toEqual([
    { type: 'attach.file', ...FILE },
  ])
})

test('files that did not go are said once, with why', () => {
  const { store } = page('starting')
  const waits: (() => void)[] = []
  takeShared(store, { ...NOTHING, files: [FILE] }, (run) => {
    waits.push(run)
    return () => undefined
  })
  waits[0]?.()
  expect(toastShown()).toEqual(["plan.pdf wasn't attached", 'Because the computer did not answer.'])
  const missed = ['a.mov', 'b.mov'].map((name) => ({ name, why: 'it is over 20 MB' }))
  takeShared(store, { ...NOTHING, missed })
  expect(toastShown()).toEqual(["2 files weren't attached", 'Because it is over 20 MB.'])
})

test('parts for a chat are told with its name, and wait in its draft when no field takes them', () => {
  const { store, draft } = page()
  const heard: Signal[] = []
  const stop = store.host.listen((signal) => 'parts' in signal && heard.push(signal))
  const parts = [{ kind: 'text', text: 'one' }] as const
  store.host.signal({ type: 'insert', parts })
  store.receive({ type: 'insert', parts })
  expect(heard).toEqual([
    { type: 'insert', parts, into: 'draft' },
    { type: 'insert', parts, into: 'draft' },
  ])
  expect(draft().text).toBe('one\none')
  stop()
  // A field on the screen takes them itself: the draft is its own to write.
  store.host.listen((signal) => {
    if ('parts' in signal) store.host.writeDraft('draft', { text: 'mine', parts: [] })
  })
  store.host.signal({ type: 'insert', parts })
  expect(draft().text).toBe('mine')
})
