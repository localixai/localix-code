/**
 * The project's new session as the side and the window keep it (docs/windows.md, Sessions): its
 * row stays at the head of the side's list with a neutral icon and summary of open tools while it
 * holds unsent words or open documents and another session is shown; a session started from it
 * takes its documents with it without bleeding into other sessions; and deleting a session cleans
 * up its persisted docs from memory and storage.
 */
import { describe, expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import type { SessionId, SessionRow } from '@localix-code/contracts'

import { DraftRow } from '../src/home/session-draft.tsx'
import { createDocsStore } from '../src/workspace/docs-store.ts'
import { opened } from '../src/workspace/docs.ts'
import { draftChat, draftDetailOf, draftIconOf } from '../src/workspace/draft-chat.ts'
import { NEW_WORK, adoptNewWork, newWorkHolds } from '../src/workspace/new-work.ts'

const NOTHING = { text: '', parts: [] }

function makeStore() {
  const kept = new Map<string, string>()
  const docs = createDocsStore(
    { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => void kept.set(key, value) },
    'docs',
    () => {},
  )
  return { docs, kept }
}

const row = (id: string): SessionRow => ({ id, cwd: '/work/app', title: 'Fix it' }) as never
const atChat = { kind: 'session', session: 'chat-1' as SessionId } as const
const atNew = { kind: 'home' } as const

describe('the new session in the side', () => {
  test('is the row shown while it is the one in front', () => {
    const draft = draftChat(
      { route: atNew, sessions: [], folder: '/work/app', holds: false },
      () => {},
    )
    expect(draft).toMatchObject({ name: 'New Session', shown: true, icon: 'chat' })
    expect(draft?.detail).toBeUndefined()
  })

  test('stays, not shown, while another session is in front and it holds something', () => {
    const at = { route: atChat, sessions: [row('chat-1')], folder: '/work/app', holds: true }
    expect(draftChat(at, () => {})).toMatchObject({ name: 'New Session', shown: false })
  })

  test('goes once another session is in front and it holds nothing', () => {
    const at = { route: atChat, sessions: [row('chat-1')], folder: '/work/app', holds: false }
    expect(draftChat(at, () => {})).toBeNull()
  })

  test('holds unsent words, chips or open documents', () => {
    const { docs } = makeStore()
    expect(newWorkHolds(NOTHING, docs)).toBe(false)
    expect(newWorkHolds({ text: '  ', parts: [] }, docs)).toBe(false)
    expect(newWorkHolds({ text: 'half an idea', parts: [] }, docs)).toBe(true)
    docs.change(NEW_WORK, (now) => opened(now, { kind: 'terminal', id: 't1' }))
    expect(newWorkHolds(NOTHING, docs)).toBe(true)
  })

  test('summarises terminal-only, browser-only, and mixed unstarted sessions with neutral icons', () => {
    const names = new Map([['t1', 'zsh']])
    const oneTerm = [{ kind: 'terminal' as const, id: 't1' }]
    const twoTerms = [
      { kind: 'terminal' as const, id: 't1' },
      { kind: 'terminal' as const, id: 't2' },
    ]
    const onePage = [{ kind: 'page' as const, id: 'p1', url: 'https://localhost:3000' }]
    const mixed = [...oneTerm, ...onePage]
    const twoFiles = [
      { kind: 'file' as const, path: 'a.ts' },
      { kind: 'file' as const, path: 'b.ts' },
    ]

    expect(draftIconOf(oneTerm)).toBe('terminal')
    expect(draftDetailOf(oneTerm, names)).toBe('zsh')
    expect(draftDetailOf(oneTerm)).toBe('1 terminal')
    expect(draftIconOf(twoTerms)).toBe('terminal')
    expect(draftDetailOf(twoTerms, names)).toBe('2 terminals')
    expect(draftIconOf(onePage)).toBe('globe')
    expect(draftDetailOf(onePage)).toBe('1 page')
    expect(draftIconOf(mixed)).toBe('chat')
    expect(draftDetailOf(mixed, names)).toBe('1 terminal · 1 page')
    expect(draftIconOf(twoFiles)).toBe('chat')
    expect(draftDetailOf(twoFiles)).toBe('2 tabs')

    const draft = draftChat(
      {
        route: atChat,
        sessions: [row('chat-1')],
        folder: '/work/app',
        holds: true,
        docs: oneTerm,
        names,
      },
      () => {},
    )
    expect(draft).toMatchObject({
      name: 'New Session',
      icon: 'terminal',
      detail: 'zsh',
      shown: false,
    })
    if (draft === null) throw new Error('expected draft')
    const html = renderToStaticMarkup(createElement(DraftRow, { draft }))
    expect(html).toContain('aria-label="New session"')
    expect(html).toContain('New Session')
    expect(html).toContain('zsh')
    expect(html).not.toContain('lx-harness-icon')
  })
})

describe('a session started from the new session and per-session isolation', () => {
  test('takes its terminals and pages cleanly, leaving new session empty and other sessions untouched', () => {
    const { docs } = makeStore()
    docs.change('other', (now) => opened(now, { kind: 'file', path: 'other.ts' }))
    docs.change(NEW_WORK, (now) => opened(now, { kind: 'terminal', id: 't1' }))
    docs.change(NEW_WORK, (now) =>
      opened(now, { kind: 'page', id: 'p1', url: 'https://example.com' }),
    )
    adoptNewWork(docs, 'chat-1')
    expect(docs.get('chat-1').docs).toEqual([
      { kind: 'terminal', id: 't1' },
      { kind: 'page', id: 'p1', url: 'https://example.com' },
    ])
    expect(docs.get('chat-1').front).toBe('p:p1')
    expect(docs.get(NEW_WORK).docs).toEqual([])
    expect(docs.get('other').docs).toEqual([{ kind: 'file', path: 'other.ts' }])
  })

  test('keeps what the session already had', () => {
    const { docs } = makeStore()
    docs.change('chat-1', (now) => opened(now, { kind: 'file', path: 'a.ts' }))
    docs.change(NEW_WORK, (now) => opened(now, { kind: 'terminal', id: 't1' }))
    adoptNewWork(docs, 'chat-1')
    expect(docs.get('chat-1').docs).toEqual([{ kind: 'file', path: 'a.ts' }])
    expect(docs.get(NEW_WORK).docs).toEqual([{ kind: 'terminal', id: 't1' }])
  })

  test('docs-store.remove cleans up a deleted session from memory, storage, and notifies listeners', () => {
    const { docs, kept } = makeStore()
    let notified = 0
    const stop = docs.subscribe(() => {
      notified += 1
    })
    docs.change('chat-1', (now) => opened(now, { kind: 'terminal', id: 't1' }))
    docs.change('chat-2', (now) => opened(now, { kind: 'file', path: 'keep.ts' }))
    const before = notified

    docs.remove('chat-1')
    expect(notified).toBe(before + 1)
    expect(docs.get('chat-1').docs).toEqual([])
    expect(docs.get('chat-2').docs).toEqual([{ kind: 'file', path: 'keep.ts' }])
    expect(docs.every()).toEqual([docs.get('chat-2')])
    const saved = JSON.parse(kept.get('docs') ?? '{}') as Record<string, unknown>
    expect('chat-1' in saved).toBe(false)
    expect('chat-2' in saved).toBe(true)

    // Removing a missing session is a no-op and does not fire listeners.
    docs.remove('missing')
    expect(notified).toBe(before + 1)
    stop()
  })
})
