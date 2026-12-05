/**
 * A sheet sized by what it holds follows a change of it smoothly: its height is the content's,
 * measured again whenever the content's size changes, so a stage after another (a sign-in's
 * "Try again") is an ease to the new height, not a jump. The first height is the content's as is.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { SettlingHeight } from '../src/kit/shared/ui/settling-height.tsx'

const page = new Window()
const observed: (() => void)[] = []
let size = 120

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    Element: page.Element,
    Node: page.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
    ResizeObserver: class {
      constructor(callback: () => void) {
        observed.push(callback)
      }
      observe() {}
      disconnect() {}
    },
  })
  Object.defineProperty(page.HTMLElement.prototype, 'offsetHeight', { get: () => size })
})
afterAll(async () => {
  await page.happyDOM.close()
})

test('the height is the content’s, and follows it when it changes', async () => {
  const root = page.document.createElement('div')
  page.document.body.append(root)
  await act(async () => {
    createRoot(root as unknown as Element).render(
      <SettlingHeight>
        <p>Waiting</p>
      </SettlingHeight>,
    )
  })
  const box = root.querySelector('.phone-settling') as unknown as HTMLElement
  expect(box.style.height).toBe('120px')
  expect(box.hasAttribute('data-measured')).toBe(true)
  size = 200
  await act(async () => {
    for (const measure of observed) measure()
  })
  expect(box.style.height).toBe('200px')
})
