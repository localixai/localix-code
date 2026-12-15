/**
 * A popover whose panel takes Escape itself (the model picker): the panel hears it while it has
 * the focus; with the focus elsewhere, a tap having left it on the page or the phone's Back
 * sending the key there, the popover shuts, so Escape never does nothing.
 */
import { afterEach, beforeEach, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import { Popover } from '../src/controls/popover.tsx'

let window: Window
let root: Root
let host: HTMLElement

beforeEach(() => {
  window = new Window()
  Object.assign(globalThis, {
    window,
    document: window.document,
    HTMLElement: window.HTMLElement,
    Node: window.Node,
    Element: window.Element,
    getComputedStyle: window.getComputedStyle.bind(window),
    requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
    cancelAnimationFrame: (id: number) => clearTimeout(id),
    KeyboardEvent: window.KeyboardEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
  host = window.document.createElement('div') as unknown as HTMLElement
  window.document.body.append(host as never)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  await window.happyDOM.close()
})

async function show(): Promise<string[]> {
  const said: string[] = []
  const anchor = createRef<HTMLElement>()
  await act(async () =>
    root.render(
      <Popover open close={() => said.push('closed')} anchor={anchor} escape={false}>
        <input aria-label="Search" />
      </Popover>,
    ),
  )
  return said
}

const escape = (target: EventTarget) =>
  act(async () => {
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    )
  })

test('with the focus in the panel, Escape is the panel’s', async () => {
  const said = await show()
  const field = window.document.querySelector('input')
  if (field === null) throw new Error('no field')
  field.focus()
  await escape(field as never)
  expect(said).toEqual([])
})

test('with the focus elsewhere, Escape shuts the popover', async () => {
  const said = await show()
  await escape(window.document.body as never)
  expect(said).toEqual(['closed'])
})
