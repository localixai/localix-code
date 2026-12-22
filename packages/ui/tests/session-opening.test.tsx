/**
 * Session opening skeleton: a cold-opening session (`open !== 'live'` with no items yet) shows the
 * calm opening skeleton until its page commits it `live`, while a session opening again after a
 * reconnect keeps its rows on screen (the core keeps them until the page takes their place).
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { SessionView, ViewState } from '@localix-code/contracts'
import { itemId, sessionId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { HistoryProvider } from '../src/home/history.tsx'
import { EMPTY_DRAFT, HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'
import { SessionScreen } from '../src/session/session-screen.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())

const roots: Root[] = []
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount()
  })
  document.body.innerHTML = ''
})

const ID = sessionId('s-opening') as NonNullable<ReturnType<typeof sessionId>>
const ITEM_ID = itemId('m1') as NonNullable<ReturnType<typeof itemId>>

const host: UiHost = {
  post: () => undefined,
  navigate: () => undefined,
  readDraft: () => EMPTY_DRAFT,
  writeDraft: () => undefined,
  listen: () => () => undefined,
  signal: () => undefined,
  links: { read: () => undefined, subscribe: () => () => undefined },
}

function sessionOf(open: SessionView['open'], withItem: boolean): SessionView {
  return {
    id: ID,
    title: 'Large chat',
    cwd: '/w',
    harness: null,
    open,
    turn: { state: 'idle', since: null, stopReason: null },
    items: withItem
      ? [
          {
            kind: 'user',
            id: ITEM_ID,
            parts: [{ kind: 'text', text: 'Hello' }],
            at: null,
            echo: 'confirmed',
            subagent: null,
          },
        ]
      : [],
    asks: [],
    options: [],
    commands: [],
    plan: [],
    usage: null,
    history: open === 'live' ? 'complete' : 'loading',
    queue: [],
    queueHeld: false,
    suggestions: [],
    subagents: [],
    background: [],
  }
}

function stateWith(session: SessionView): ViewState {
  return { ...EMPTY_STATE, open: { [ID]: session } }
}

test('cold open shows the opening skeleton until the page comes, then the transcript', async () => {
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  roots.push(root)

  const draw = async (session: SessionView) => {
    await act(async () =>
      root.render(
        <HostProvider value={host}>
          <SessionScreen state={stateWith(session)} id={ID} />
        </HostProvider>,
      ),
    )
  }

  await draw(sessionOf('opening', false))
  expect(node.querySelector('.lx-session-opening')?.getAttribute('aria-busy')).toBe('true')
  expect(node.querySelector('.lx-session-opening')?.getAttribute('aria-label')).toBe('Large chat')

  await draw(sessionOf('live', true))
  expect(node.querySelector('.lx-session-opening')).toBeNull()
  expect(node.textContent).toContain('Hello')
})

test('a previously live session keeps its items steady while reconnecting instead of flashing the skeleton', async () => {
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  roots.push(root)

  const draw = async (session: SessionView) => {
    await act(async () =>
      root.render(
        <HostProvider value={host}>
          <SessionScreen state={stateWith(session)} id={ID} />
        </HostProvider>,
      ),
    )
  }

  await draw(sessionOf('live', true))
  expect(node.textContent).toContain('Hello')

  await draw(sessionOf('opening', true))
  expect(node.querySelector('.lx-session-opening')).toBeNull()
  expect(node.textContent).toContain('Hello')
})

test('a chat started and never written to offers what a new one does', async () => {
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  roots.push(root)
  await act(async () =>
    root.render(
      <HostProvider value={host}>
        <HistoryProvider state={EMPTY_STATE} route={{ kind: 'home' }}>
          <SessionScreen state={stateWith(sessionOf('live', false))} id={ID} />
        </HistoryProvider>
      </HostProvider>,
    ),
  )
  const rows = [...node.querySelectorAll('.lx-empty-draft .lx-start-row')]
  expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual([
    'Add Context…',
    'Commands',
    'Session History',
  ])
})
