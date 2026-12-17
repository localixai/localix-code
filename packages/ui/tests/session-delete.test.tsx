/**
 * Deleting a session through the shared dialog inside a window removes its persisted documents
 * from memory and storage, leaves other sessions untouched, and returns to New Session when the
 * active session was deleted.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Intent } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'

import { createPageStore } from '../src/page/store.ts'
import { ChatQuestions } from '../src/sessions/chat-questions.tsx'
import { createDocsStore } from '../src/workspace/docs-store.ts'
import { opened } from '../src/workspace/docs.ts'
import { WindowScope } from '../src/workspace/new-work-scope.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
const frame = globalThis.requestAnimationFrame
globalThis.requestAnimationFrame = (run: FrameRequestCallback) => (run(0), 0)
afterAll(async () => {
  globalThis.requestAnimationFrame = frame
  await page.happyDOM.close()
})

test('confirming delete removes the session’s persisted docs and keeps other sessions intact', async () => {
  const sid = sessionId('s-del')
  const otherId = sessionId('s-keep')
  if (sid === null || otherId === null) throw new Error('invalid id')
  const posted: Intent[] = []
  const store = createPageStore({
    post: (intent) => posted.push(intent),
    saved: null,
    save: () => {},
  })
  store.host.navigate({ kind: 'session', session: sid })

  const kept = new Map<string, string>()
  const docs = createDocsStore(
    { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => void kept.set(key, value) },
    'docs',
    () => {},
  )
  docs.change(sid, (now) => opened(now, { kind: 'terminal', id: 't-del' }))
  docs.change(otherId, (now) => opened(now, { kind: 'file', path: 'keep.ts' }))

  let closed = false
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  await act(async () => {
    root.render(
      <WindowScope store={store} docs={docs} slots={{}}>
        <ChatQuestions
          store={store}
          question={{ kind: 'delete', chat: { id: sid, title: 'Old session' } }}
          close={() => {
            closed = true
          }}
        />
      </WindowScope>,
    )
  })

  const dialog = document.querySelector('[role="alertdialog"]')
  expect(dialog?.textContent).toContain('Delete this session?')
  expect(dialog?.textContent).toContain('list of sessions on this computer.')
  const confirm = [...(dialog?.querySelectorAll('button') ?? [])].find(
    (button) => button.textContent === 'Delete',
  )
  await act(async () => (confirm as HTMLElement | undefined)?.click())

  expect(closed).toBe(true)
  expect(posted).toContainEqual({ type: 'session.delete', id: sid })
  expect(store.snapshot().route).toEqual({ kind: 'home' })
  expect(docs.get(sid).docs).toEqual([])
  expect(docs.get(otherId).docs).toEqual([{ kind: 'file', path: 'keep.ts' }])
  const saved = JSON.parse(kept.get('docs') ?? '{}') as Record<string, unknown>
  expect(sid in saved).toBe(false)
  expect(otherId in saved).toBe(true)

  await act(async () => root.unmount())
  node.remove()
})
