/**
 * A new chat's first prompt while it starts: the chat's log at its places as skeletons, never a
 * sentence in the middle; why one did not start is said over the composer (`alerts.test.tsx`).
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { LaunchState } from '../src/home/launch-state.tsx'

const page = new Window()

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    Element: page.Element,
    Node: page.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
})
afterAll(async () => {
  await page.happyDOM.close()
})

test('while the first prompt waits, the chat’s log stands as skeletons where it will be', async () => {
  const root = page.document.createElement('div')
  page.document.body.append(root)
  await act(async () => {
    createRoot(root as unknown as Element).render(<LaunchState />)
  })
  const body = root.querySelector('.lx-draft-body')
  expect(body?.getAttribute('aria-busy')).toBe('true')
  expect(body?.getAttribute('aria-label')).toBe('Starting the chat')
  expect(body?.textContent).toBe('')
  expect(body?.querySelectorAll('.lx-log-skeleton .lx-skeleton').length).toBe(4)
})
