/**
 * Tab in a modal surface goes round what Tab itself reaches: a control kept out of the Tab order
 * (a row's star) is neither the last stop nor a place Shift-Tab lands on. With no stop in it, what
 * has the keys keeps them.
 */
import { afterAll, expect, test } from 'bun:test'
import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'

import { useFirstFocus } from '../src/controls/dialog-hooks.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())

function Card() {
  const card = useRef<HTMLDivElement>(null)
  useFirstFocus(card, card)
  return (
    <div ref={card} tabIndex={-1}>
      <input />
      <button type="button" id="last">
        Last
      </button>
      <button type="button" tabIndex={-1}>
        Star
      </button>
    </div>
  )
}

/** Presses Tab where the focus is; whether the step is left to the browser. */
function tab(shiftKey: boolean): boolean {
  const how = { key: 'Tab', shiftKey, bubbles: true, cancelable: true }
  const press = new page.KeyboardEvent('keydown', how)
  document.activeElement?.dispatchEvent(press as never)
  return !press.defaultPrevented
}

test('Tab past the last stop comes to the first, and Shift-Tab from the first to the last', () => {
  const box = document.body.appendChild(document.createElement('div'))
  const root = createRoot(box)
  act(() => root.render(<Card />))
  const field = box.querySelector('input')
  const last = box.querySelector<HTMLElement>('#last')
  last?.focus()
  tab(false)
  expect(document.activeElement === field).toBe(true)
  tab(true)
  expect(document.activeElement === last).toBe(true)
  act(() => root.unmount())
  box.remove()
})

/** A page of choices the arrows move through, itself no stop of Tab: the model picker's Mode. */
function Choices() {
  const card = useRef<HTMLDivElement>(null)
  useFirstFocus(card, card)
  return (
    <div ref={card} tabIndex={-1}>
      <div id="choices" role="listbox" aria-label="Mode" tabIndex={-1} />
    </div>
  )
}

test('Tab where nothing is a stop leaves the keys with what has them', () => {
  const box = document.body.appendChild(document.createElement('div'))
  const root = createRoot(box)
  act(() => root.render(<Choices />))
  const choices = box.querySelector<HTMLElement>('#choices')
  choices?.focus()
  // Whether the browser may step on: it would go out of the page, and the keys to the card.
  expect(tab(false)).toBe(false)
  expect(tab(true)).toBe(false)
  // From the card itself it may: to a text that only scrolls.
  box.querySelector<HTMLElement>('div')?.focus()
  expect(tab(false)).toBe(true)
  act(() => root.unmount())
  box.remove()
})
