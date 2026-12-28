/**
 * A row whose actions a long press opens (`HoldRow`), under a mouse: a right click opens the same
 * menu, the browser's own stays shut, and the action picked is done without the row being pressed.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { HoldRow } from '../src/controls/hold-row.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => {
  await page.happyDOM.close()
})

test('a right click opens the actions, and the one picked is done', async () => {
  const done: string[] = []
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  await act(async () => {
    root.render(
      <HoldRow
        label="shop"
        acts={[
          { label: 'Pin', icon: 'pin', run: () => done.push('pin') },
          { label: 'Remove', icon: 'trash', danger: true, run: () => done.push('remove') },
        ]}
      >
        <button type="button" id="row" onClick={() => done.push('open')}>
          shop
        </button>
      </HoldRow>,
    )
  })
  const event = new page.MouseEvent('contextmenu', { bubbles: true, cancelable: true })
  await act(async () => {
    document.querySelector('#row')?.dispatchEvent(event as unknown as Event)
  })
  expect(event.defaultPrevented).toBe(true)
  const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
  expect(items.map((each) => each.textContent?.trim())).toEqual(['Pin', 'Remove'])
  await act(async () => items[1]?.click())
  expect(done).toEqual(['remove'])
  await act(async () => root.unmount())
})
