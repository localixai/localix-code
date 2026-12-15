/**
 * The core is told whether the person is at the window: shown and holding the keys. A terminal
 * shown in a window they left is out of sight, so a long command that ends there is news.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Intent } from '@localix-code/contracts'

import type { PageStore } from '../src/page/store.ts'
import { createPageStore } from '../src/page/store.ts'
import { useLooking } from '../src/workspace/looking.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())

function Looker({ store }: { readonly store: PageStore }) {
  useLooking(store)
  return null
}

test('told at once, then as the window takes or loses the keys, and only on a change', () => {
  const posted: Intent[] = []
  const store = createPageStore({
    post: (intent) => posted.push(intent),
    saved: null,
    save: () => undefined,
  })
  let focused = true
  page.document.hasFocus = () => focused
  const root = createRoot(
    page.document.body.appendChild(page.document.createElement('div')) as never,
  )
  act(() => root.render(<Looker store={store} />))
  const told = () =>
    posted.flatMap((intent) => (intent.type === 'term.looking' ? [intent.looking] : []))
  expect(told()).toEqual([true])
  focused = false
  act(() => void page.dispatchEvent(new page.Event('blur')))
  act(() => void page.dispatchEvent(new page.Event('blur')))
  expect(told()).toEqual([true, false])
  focused = true
  act(() => void page.dispatchEvent(new page.Event('focus')))
  expect(told()).toEqual([true, false, true])
  act(() => root.unmount())
})
