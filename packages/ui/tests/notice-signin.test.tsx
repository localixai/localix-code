/**
 * The agents panel, as a person uses it: opening it asks for the registry's list, an agent of the
 * list is added by its button, one added from the registry is removed by its, a harness that signs
 * in is signed in by its way, and what is being done or went wrong is said in the panel.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Intent, NoticeItem, ViewState } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { HistoryProvider } from '../src/home/history.tsx'
import { Notice } from '../src/session/items/notice.tsx'
import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'

const page = new Window()

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    SVGElement: page.SVGElement,
    Element: page.Element,
    Node: page.Node,
    getComputedStyle: page.getComputedStyle.bind(page),
    requestAnimationFrame: page.requestAnimationFrame.bind(page),
    cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
    IS_REACT_ACT_ENVIRONMENT: true,
  })
})
afterAll(async () => {
  await page.happyDOM.close()
})

/** A host that keeps what the page posts; every other member does nothing. */
function recording(posted: Intent[]): UiHost {
  const idle = (): unknown =>
    new Proxy(() => undefined, { get: () => idle(), apply: () => undefined })
  return new Proxy(idle() as object, {
    get: (_target, key) => (key === 'post' ? (intent: Intent) => posted.push(intent) : idle()),
  }) as UiHost
}

const state: ViewState = {
  ...EMPTY_STATE,
  connection: { ...EMPTY_STATE.connection, phase: 'ready' },
}

const notice = (over: Partial<NoticeItem>): NoticeItem =>
  ({
    kind: 'notice',
    id: 'n1',
    level: 'error',
    text: 'The agent could not finish: Authentication required',
    subagent: null,
    retry: null,
    ...over,
  }) as NoticeItem

async function shown(item: NoticeItem) {
  const posted: Intent[] = []
  const root = page.document.createElement('div')
  page.document.body.append(root)
  await act(async () => {
    createRoot(root as unknown as Element).render(
      <HostProvider value={recording(posted)}>
        <HistoryProvider state={state} route={{ kind: 'home' }}>
          <Notice item={item} />
        </HistoryProvider>
      </HostProvider>,
    )
  })
  return root
}

// An agent just added and not signed in answers its first prompt "Authentication required"; the
// notice takes the person to where it signs in, not only says so.
test('a notice that needs a sign-in offers Sign In, which opens the agents panel', async () => {
  const root = await shown(notice({ signIn: true }))
  const button = [...root.querySelectorAll('button')].find((b) => b.textContent === 'Sign In')
  expect(button).toBeDefined()
  await act(async () => {
    button?.click()
  })
  expect(root.textContent).toContain('Add from the ACP registry')
})

test('any other notice offers no sign-in', async () => {
  const root = await shown(notice({ text: 'The agent stopped' }))
  expect([...root.querySelectorAll('button')].some((b) => b.textContent === 'Sign In')).toBe(false)
})
