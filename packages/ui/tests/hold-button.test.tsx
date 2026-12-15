/**
 * The button held to confirm as a person holds it: a press alone does nothing; let go early and
 * nothing happens; held until its fill has run, it confirms once and says what was done, and the
 * keyboard holds it with Space as the pointer does.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { HoldButton } from '../src/controls/hold-button.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.happyDOM.close())

async function draw(): Promise<{ button: HTMLButtonElement; confirmed: () => number }> {
  document.body.innerHTML = ''
  const host = document.createElement('div')
  document.body.append(host)
  let count = 0
  await act(async () =>
    createRoot(host).render(
      <HoldButton done="Removed" confirm={() => (count += 1)}>
        Hold to Remove
      </HoldButton>,
    ),
  )
  const button = host.querySelector('button')
  if (button === null) throw new Error('no button')
  return { button, confirmed: () => count }
}

/** The fill's transition ending, as the browser says when the hold's time has run. */
const filled = (button: HTMLButtonElement) => {
  const fill = button.querySelector('.lx-hold-fill')
  const ended = new window.Event('transitionend', { bubbles: true })
  Object.defineProperty(ended, 'propertyName', { value: 'transform' })
  act(() => {
    fill?.dispatchEvent(ended)
  })
}

const key = (button: HTMLButtonElement, type: 'keydown' | 'keyup'): void => {
  act(() => {
    button.dispatchEvent(new window.KeyboardEvent(type, { key: ' ', bubbles: true }))
  })
}

test('a press alone, or a hold let go early, confirms nothing', async () => {
  const { button, confirmed } = await draw()
  act(() => button.click())
  key(button, 'keydown')
  expect(button.hasAttribute('data-holding')).toBe(true)
  key(button, 'keyup')
  expect(button.hasAttribute('data-holding')).toBe(false)
  filled(button)
  expect(confirmed()).toBe(0)
  expect(button.textContent).toBe('Hold to Remove')
})

test('held until the fill has run, it confirms once and says what was done', async () => {
  const { button, confirmed } = await draw()
  key(button, 'keydown')
  filled(button)
  expect(confirmed()).toBe(1)
  expect(button.textContent).toBe('Removed')
  expect(button.getAttribute('aria-disabled')).toBe('true')
  key(button, 'keydown')
  filled(button)
  expect(confirmed()).toBe(1)
})
