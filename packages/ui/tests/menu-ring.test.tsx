/**
 * A menu gives the focus back to the button that opened it; the keyboard's ring shows there only
 * when the keyboard was used: a row pressed with the pointer leaves the button as it was.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { Menu } from '../src/controls/menu.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => {
  await page.happyDOM.close()
})

const key = (name: string) => (menu: Element) =>
  void menu.dispatchEvent(
    new page.KeyboardEvent('keydown', { key: name, bubbles: true }) as unknown as Event,
  )

test('the ring stands on the button after a key, and not after a press', async () => {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  await act(async () =>
    root.render(
      <Menu
        label="New"
        entries={[{ id: 'one', label: 'New Session' }]}
        pick={() => undefined}
        trigger={(props) => (
          <button {...props} type="button">
            New
          </button>
        )}
      />,
    ),
  )
  const button = host.querySelector('button')
  if (button === null) throw new Error('no button')
  const rings: unknown[] = []
  const focus = button.focus.bind(button)
  button.focus = (options?: FocusOptions) => {
    rings.push(options?.focusVisible)
    focus()
  }
  const opened = async (then: (menu: Element) => void) => {
    await act(async () => button.click())
    const menu = document.querySelector('[role="menu"]')
    if (menu === null) throw new Error('no menu')
    await act(async () => then(menu))
  }
  await opened((menu) => menu.querySelector<HTMLElement>('[role="menuitem"]')?.click())
  await opened(key('Enter'))
  await opened(key('Escape'))
  expect(rings).toEqual([false, true, true])
  await act(async () => root.unmount())
})
