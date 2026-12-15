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

  test('a link already chosen opens outside at once; a chip asks as a link does', async () => {
    const before = opened.length
    await click('https://example.dev/chosen', true)
    expect(opened.slice(before)).toEqual(['https://example.dev/chosen'])
    await act(async () => askAboutLink('https://example.dev/chip'))
    expect(document.querySelector('.lx-menu-head')?.textContent).toContain(
      'https://example.dev/chip',
    )
  })
})
