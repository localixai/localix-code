/**
 * A link in a view that opens tabs of its own (the page in a browser): a click asks where it opens,
 * as everywhere, and a middle press is the browser's own, a tab behind this one. The app's window,
 * which has no tab to open, asks on both (`link-ask.test.tsx`).
 */
import { afterAll, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'

import { watchLinks } from '../src/page/link-leave.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())
MotionGlobalConfig.skipAnimations = true

await act(async () =>
  watchLinks({
    open: () => Promise.resolve(),
    copy: () => Promise.resolve(),
    log: () => undefined,
    tabs: true,
  }),
)

test('a middle press is left to the browser, a click asks', async () => {
  const link = document.body.appendChild(document.createElement('a'))
  link.href = 'https://example.dev/tab'
  const press = async (kind: 'click' | 'auxclick', button: number) => {
    const event = new page.MouseEvent(kind, { button, bubbles: true, cancelable: true })
    await act(async () => void link.dispatchEvent(event as unknown as MouseEvent))
    return event.defaultPrevented
  }
  expect(await press('auxclick', 1)).toBe(false)
  expect(document.querySelector('.lx-menu-head')).toBeNull()
  expect(await press('click', 0)).toBe(true)
  expect(document.querySelector('.lx-menu-head')?.textContent).toContain('https://example.dev/tab')
})
