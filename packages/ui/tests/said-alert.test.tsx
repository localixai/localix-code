/**
 * What the host says of the person's own act (a file that could not be attached), as the person
 * sees it over the composer: one warning line with what failed and why, the newest in place of
 * the one before, hidden by its ×.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { AlertLine } from '../src/dock/alert-line.tsx'
import { useSaidAlert } from '../src/dock/said-alert.ts'
import type { Signal, UiHost } from '../src/host.tsx'
import { EMPTY_DRAFT, HostProvider } from '../src/host.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => page.happyDOM.close())

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
})

/** A host whose signals the test sends; every other member does nothing. */
function signalling() {
  const listeners = new Set<(signal: Signal) => void>()
  const idle = (): unknown =>
    new Proxy(() => undefined, { get: () => idle(), apply: () => undefined })
  const host = new Proxy(idle() as object, {
    get: (_target, key) =>
      key === 'listen'
        ? (listener: (signal: Signal) => void) => {
            listeners.add(listener)
            return () => listeners.delete(listener)
          }
        : key === 'readDraft'
          ? () => EMPTY_DRAFT
          : key === 'followDrafts'
            ? undefined
            : idle(),
  }) as UiHost
  const say = (text: string) =>
    act(async () => {
      for (const listener of listeners) listener({ type: 'said', text })
    })
  return { host, say }
}

function Said() {
  const alert = useSaidAlert('chat')
  return alert ? <AlertLine alert={alert} /> : null
}

test('a file not attached is said over the composer, replaced by the next, hidden by ×', async () => {
  const { host, say } = signalling()
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () =>
    root?.render(
      <HostProvider value={host}>
        <Said />
      </HostProvider>,
    ),
  )
  expect(node.textContent).toBe('')
  await say("huge.bin wasn't attached: it is over 20 MB")
  expect(node.textContent).toContain("huge.bin wasn't attached: it is over 20 MB")
  await say("a.pdf wasn't attached: this localixd writes text files only")
  expect(node.textContent).not.toContain('huge.bin')
  expect(node.textContent).toContain('a.pdf')
  const hide = node.querySelector<HTMLButtonElement>('button[aria-label="Hide"]')
  await act(async () => hide?.click())
  expect(node.textContent).toBe('')
})
