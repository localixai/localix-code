/**
 * A new chat's first prompt while it starts is said in the middle of the chat, as every empty and
 * waiting place is ("Starting localixd" too); why one did not start is said over the composer
 * (`alerts.test.tsx`).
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

test('while the first prompt waits, the chat says it is starting in its middle', async () => {
  const root = page.document.createElement('div')
  page.document.body.append(root)
  await act(async () => {
    createRoot(root as unknown as Element).render(<LaunchState />)
  })
  const body = root.querySelector('.lx-draft-body')
  expect(body?.classList.contains('lx-draft-waiting')).toBe(true)
  expect(body?.getAttribute('aria-busy')).toBe('true')
  expect(body?.querySelector('[role="status"]')?.textContent).toBe('Starting the chat…')
})
