/**
 * A new chat's first prompt, starting or failed, is said in the middle of the chat, as every
 * empty and waiting place is ("Starting localixd" too), not in a line over the composer.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { LaunchState } from '../src/home/launch-state.tsx'
import type { FirstPrompt } from '../src/home/use-first-prompt.ts'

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

const first = (over: Partial<FirstPrompt>): FirstPrompt => ({
  waiting: null,
  error: null,
  generation: 0,
  send: () => undefined,
  retry: () => undefined,
  ...over,
})

async function render(state: FirstPrompt) {
  const root = page.document.createElement('div')
  page.document.body.append(root)
  await act(async () => {
    createRoot(root as unknown as Element).render(<LaunchState first={state} />)
  })
  return root
}

test('while the first prompt waits, the chat says it is starting in its middle', async () => {
  const root = await render(first({ waiting: { key: 'k' as never, parts: [] } }))
  const body = root.querySelector('.lx-draft-body')
  expect(body?.classList.contains('lx-draft-waiting')).toBe(true)
  expect(body?.getAttribute('aria-busy')).toBe('true')
  expect(body?.querySelector('[role="status"]')?.textContent).toBe('Starting the chat…')
  expect(root.querySelector('.lx-launch-note')).toBeNull()
})

test('a failed start says why in the middle, and its Retry tries again', async () => {
  let retried = 0
  const root = await render(first({ error: 'No agent answered', retry: () => (retried += 1) }))
  const body = root.querySelector('.lx-draft-body.lx-draft-waiting')
  const alert = body?.querySelector('[role="alert"]')
  expect(alert?.textContent).toContain('No agent answered')
  const button = alert?.querySelector('button')
  expect(button?.textContent).toBe('Retry')
  await act(async () => {
    ;(button as unknown as HTMLButtonElement).click()
  })
  expect(retried).toBe(1)
})

test('with nothing starting or failed, it draws nothing', async () => {
  const root = await render(first({}))
  expect(root.innerHTML).toBe('')
})
