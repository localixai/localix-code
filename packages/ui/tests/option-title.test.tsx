/**
 * A menu row's tooltip: only for a name that is cut, since one that is read whole needs no second
 * copy of it, and the system's tooltip stays over the page after the menu has shut.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { OptionList } from '../src/controls/option-list.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.happyDOM.close())

/** The tooltip of a row's name, `full` wide in a place of 100, once the pointer is on it. */
function tooltip(full: number): string {
  const element = page.document.createElement('div')
  page.document.body.append(element)
  const root = createRoot(element as unknown as Element)
  act(() =>
    root.render(
      <OptionList
        entries={[{ id: 'device', label: 'New Device…' }]}
        active={0}
        setActive={() => undefined}
        pick={() => undefined}
        role="menu"
        label="New"
        idPrefix="new"
      />,
    ),
  )
  const name = element.querySelector('.lx-list-label')
  if (!name) throw new Error('the row has no name')
  Object.defineProperty(name, 'scrollWidth', { value: full })
  Object.defineProperty(name, 'clientWidth', { value: 100 })
  act(() => {
    name.dispatchEvent(new page.MouseEvent('mouseover', { bubbles: true }))
  })
  const said = name.getAttribute('title') ?? ''
  act(() => root.unmount())
  return said
}

test('a name read whole has no tooltip', () => {
  expect(tooltip(80)).toBe('')
})

test('a name that is cut says itself whole in a tooltip', () => {
  expect(tooltip(180)).toBe('New Device…')
})
