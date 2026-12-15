/**
 * The `@` list's path below its top, as a person reads and presses it: "@ › Git › Commits", the
 * last step where they stand and no button, Back one level up, `@` to the top.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { MentionCrumbs } from '../src/composer/mention-crumbs.tsx'

const page = new Window()

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    Element: page.Element,
    Node: page.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
    // The path measures its edges (`use-edges.ts`); the page has nothing to lay out.
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
    MutationObserver: page.MutationObserver,
  })
})
afterAll(async () => {
  await page.happyDOM.close()
})

async function drawn() {
  const jumps: (string | null)[] = []
  const element = page.document.createElement('div')
  page.document.body.appendChild(element)
  const root = createRoot(element as unknown as Element)
  const crumbs = [
    { scope: 'git', label: 'Git' },
    { scope: 'git/commits:/w', label: 'Commits' },
  ]
  await act(async () => root.render(<MentionCrumbs crumbs={crumbs} jump={(s) => jumps.push(s)} />))
  const done = async () => {
    await act(async () => root.unmount())
    element.remove()
  }
  return { element, jumps, done }
}

test('the path reads from @ down to where the person stands', async () => {
  const { element, done } = await drawn()
  const steps = [...element.querySelectorAll('.lx-crumb')].map((n) => n.textContent)
  expect(steps).toEqual(['@', 'Git', 'Commits'])
  expect(element.querySelector('[aria-current="page"]')?.textContent).toBe('Commits')
  expect(element.querySelector('[aria-current="page"]')?.tagName).not.toBe('BUTTON')
  await done()
})

test('Back goes one level up, and @ to the top', async () => {
  const { element, jumps, done } = await drawn()
  const back = element.querySelector('button[aria-label="Back"]') as unknown as HTMLButtonElement
  await act(async () => back.click())
  const top = [...element.querySelectorAll('button.lx-crumb')].find((b) => b.textContent === '@')
  await act(async () => (top as unknown as HTMLButtonElement).click())
  expect(jumps).toEqual(['git', null])
  await done()
})

test('at the top the path is not drawn', async () => {
  const element = page.document.createElement('div')
  const root = createRoot(element as unknown as Element)
  await act(async () => root.render(<MentionCrumbs crumbs={[]} jump={() => undefined} />))
  expect(element.querySelector('nav')).toBeNull()
  await act(async () => root.unmount())
})
