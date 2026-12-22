/**
 * A link asks where it opens, every time (TERM-136, owner 2026-12-15): the ui's one menu at the
 * link, the address as a line over the rows; where the window shows pages of its own, Open in
 * Localix Code (first) and Open in Browser, else Open alone; a mail link has no page. A link the
 * person already chose opens outside at once; a chip's address is asked about the same way.
 */
import { afterAll, describe, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { askAboutLink, watchLinks } from '../src/page/link-leave.tsx'
import { useOpenInside } from '../src/web/in-app.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())
MotionGlobalConfig.skipAnimations = true

const opened: string[] = []
const inside: string[] = []
await act(async () =>
  watchLinks({
    open: (url) => Promise.resolve(void opened.push(url)),
    copy: () => Promise.resolve(),
    log: () => undefined,
    tabs: false,
  }),
)

function Inside() {
  useOpenInside((url) => void inside.push(url))
  return null
}

const rows = () =>
  [...document.querySelectorAll('[role="menuitem"]')].map((row) => row.textContent?.trim())

/** A link in the page, clicked as a person does. */
async function click(href: string, asked = false): Promise<void> {
  const link = document.body.appendChild(document.createElement('a'))
  link.href = href
  link.textContent = 'the link'
  if (asked) link.setAttribute('data-lx-asked', '')
  await act(async () => {
    link.click()
  })
}

/** Whether a press on a link whose address is `written`, as a reply's Markdown draws it, was taken
 *  from the page; one left to it goes nowhere in the test. */
async function taken(written: string): Promise<boolean> {
  const link = document.body.appendChild(document.createElement('a'))
  link.setAttribute('href', written)
  let left = false
  link.addEventListener('click', (event) => {
    left = !event.defaultPrevented
    event.preventDefault()
  })
  await act(async () => {
    link.dispatchEvent(new page.MouseEvent('click', { bubbles: true, cancelable: true }) as never)
  })
  return !left
}

/** A press of a button that is no click: the middle one's (1), the right one's (2). */
const pressed = (button: number): MouseEvent =>
  new page.MouseEvent('auxclick', {
    button,
    bubbles: true,
    cancelable: true,
  }) as unknown as MouseEvent

const press = async (name: string) => {
  const row = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (each) => each.textContent?.trim() === name,
  )
  await act(async () => {
    row?.click()
  })
}

describe('a link asks where it opens', () => {
  test('a web link, with no pages in the window, offers Open, the address over it', async () => {
    await click('https://example.dev/docs?a=1')
    expect(rows()).toEqual(['Open'])
    expect(document.querySelector('.lx-menu-head')?.textContent).toContain(
      'https://example.dev/docs?a=1',
    )
    await press('Open')
    expect(opened).toEqual(['https://example.dev/docs?a=1'])
  })

  test('where the window shows pages, Localix Code comes first and opens it there', async () => {
    const root = createRoot(document.body.appendChild(document.createElement('div')))
    await act(async () => root.render(<Inside />))
    await click('https://example.dev/a')
    expect(rows()).toEqual(['Open in Localix Code', 'Open in Browser'])
    await press('Open in Localix Code')
    expect(inside).toEqual(['https://example.dev/a'])
    await click('mailto:dana@acme.dev')
    expect(rows()).toEqual(['Open'])
    await act(async () => root.unmount())
  })

  test('with no tabs in the view, a middle press on a link asks as a click does', async () => {
    const link = document.body.appendChild(document.createElement('a'))
    link.href = 'https://example.dev/middle'
    const middle = pressed(1)
    await act(async () => void link.dispatchEvent(middle))
    expect(middle.defaultPrevented).toBe(true)
    expect(document.querySelector('.lx-menu-head')?.textContent).toContain(
      'https://example.dev/middle',
    )
    const right = pressed(2)
    await act(async () => void link.dispatchEvent(right))
    expect(right.defaultPrevented).toBe(false)
  })

  test('a link already chosen opens outside at once; a chip asks as a link does', async () => {
    const before = opened.length
    await click('https://example.dev/chosen', true)
    expect(opened.slice(before)).toEqual(['https://example.dev/chosen'])
    await act(async () => askAboutLink('https://example.dev/chip'))
    expect(document.querySelector('.lx-menu-head')?.textContent).toContain(
      'https://example.dev/chip',
    )
  })

  test('an address with no scheme of its own is asked about as the web address it is', async () => {
    for (const written of ['//example.dev/x', '\\\\example.dev/x', '/\\example.dev/x']) {
      expect(await taken(written)).toBe(true)
      expect(rows()).toEqual(['Open'])
      expect(document.querySelector('.lx-menu-head')?.textContent).toContain(
        'https://example.dev/x',
      )
      const before = opened.length
      await press('Open')
      expect(opened.slice(before)).toEqual(['https://example.dev/x'])
    }
  })

  test('a link that stays (a path, an anchor, a file saved) is left to the page', async () => {
    for (const written of ['src/a.ts', '/src/a.ts', '#top', '?a=1', 'blob:https://app/1'])
      expect(await taken(written)).toBe(false)
  })
})
