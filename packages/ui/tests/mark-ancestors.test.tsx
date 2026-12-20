/**
 * An element marks the ancestor its state is keyed on while it is mounted: the nearest one, or
 * every one, counted so the mark stays while any cause stays.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'

import { useMarkAncestors } from '../src/lib/mark-ancestors.ts'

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

function Cover({ every = false, on = true }: { readonly every?: boolean; readonly on?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  useMarkAncestors(box, { selector: '.app', attribute: 'data-covered', every, on })
  return <div ref={box} />
}

test('the nearest ancestor is marked while a cause is mounted, counted across causes', async () => {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const outer = () => host.querySelector('.outer')
  const inner = () => host.querySelector('.inner')
  const show = (causes: readonly ('one' | 'two')[], off = false) =>
    act(async () => {
      root.render(
        <div className="app outer">
          <div className="app inner">
            {causes.map((key) => (
              <Cover key={key} on={!off} />
            ))}
          </div>
        </div>,
      )
    })
  await show(['one', 'two'])
  expect(inner()?.getAttribute('data-covered')).toBe('2')
  expect(outer()?.hasAttribute('data-covered')).toBe(false)
  await show(['one'])
  expect(inner()?.getAttribute('data-covered')).toBe('1')
  await show(['one'], true)
  expect(inner()?.hasAttribute('data-covered')).toBe(false)
  await act(async () => root.unmount())
  host.remove()
})

test('with `every` each matching ancestor is marked', async () => {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  await act(async () => {
    root.render(
      <div className="app outer">
        <div className="app inner">
          <Cover every />
        </div>
      </div>,
    )
  })
  expect(host.querySelectorAll('[data-covered]').length).toBe(2)
  await act(async () => root.unmount())
  host.remove()
})
