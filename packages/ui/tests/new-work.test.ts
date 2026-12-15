/**
 * The project's new work session as the side and the window keep it (docs/windows.md, Work
 * sessions): its row stays at the head of the side's list while it holds unsent words or open
 * documents and another chat is shown, and a chat started from it takes its documents with it.
 */
import { describe, expect, test } from 'bun:test'

import type { SessionId, SessionRow } from '@localix-code/contracts'

import { createDocsStore } from '../src/workspace/docs-store.ts'
import { opened } from '../src/workspace/docs.ts'
import { draftChat } from '../src/workspace/draft-chat.ts'
import { NEW_WORK, adoptNewWork, newWorkHolds } from '../src/workspace/new-work.ts'

const NOTHING = { text: '', parts: [] }

function store() {
  const kept = new Map<string, string>()
  return createDocsStore(
    { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => void kept.set(key, value) },
    'docs',
    () => {},
  )
}

const row = (id: string): SessionRow => ({ id, cwd: '/work/app', title: 'Fix it' }) as never
const atChat = { kind: 'session', session: 'chat-1' as SessionId } as const
const atNew = { kind: 'home' } as const

describe('the new work session in the side', () => {
  test('is the row shown while it is the one in front', () => {
    const draft = draftChat(
      { route: atNew, sessions: [], folder: '/work/app', holds: false },
      () => {},
    )
    expect(draft).toMatchObject({ name: 'Work Session 1', shown: true })
  })

  test('stays, not shown, while another chat is in front and it holds something', () => {
    const at = { route: atChat, sessions: [row('chat-1')], folder: '/work/app', holds: true }
    expect(draftChat(at, () => {})).toMatchObject({ name: 'Work Session 2', shown: false })
  })

  test('goes once another chat is in front and it holds nothing', () => {
    const at = { route: atChat, sessions: [row('chat-1')], folder: '/work/app', holds: false }
    expect(draftChat(at, () => {})).toBeNull()
  })

  test('holds unsent words, chips or open documents', () => {
    const docs = store()
    expect(newWorkHolds(NOTHING, docs)).toBe(false)
    expect(newWorkHolds({ text: '  ', parts: [] }, docs)).toBe(false)
    expect(newWorkHolds({ text: 'half an idea', parts: [] }, docs)).toBe(true)
    docs.change(NEW_WORK, (now) => opened(now, { kind: 'terminal', id: 't1' }))
    expect(newWorkHolds(NOTHING, docs)).toBe(true)
  })
})

describe('a chat started from the new work session', () => {
  test('takes its documents, and the new work session is left empty', () => {
    const docs = store()
    docs.change(NEW_WORK, (now) => opened(now, { kind: 'terminal', id: 't1' }))
    adoptNewWork(docs, 'chat-1')
    expect(docs.get('chat-1').docs).toEqual([{ kind: 'terminal', id: 't1' }])
    expect(docs.get('chat-1').front).toBe('t:t1')
    expect(docs.get(NEW_WORK).docs).toEqual([])
  })

  test('keeps what the chat already had', () => {
    const docs = store()
    docs.change('chat-1', (now) => opened(now, { kind: 'file', path: 'a.ts' }))
    docs.change(NEW_WORK, (now) => opened(now, { kind: 'terminal', id: 't1' }))
    adoptNewWork(docs, 'chat-1')
    expect(docs.get('chat-1').docs).toEqual([{ kind: 'file', path: 'a.ts' }])
    expect(docs.get(NEW_WORK).docs).toEqual([{ kind: 'terminal', id: 't1' }])
  })
})
