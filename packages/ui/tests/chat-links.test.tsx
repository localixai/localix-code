/**
 * What a chat is linked to, at its head (`chat-links.tsx`): only as many chips as have room for
 * their names, and every other link in the menu beside them, opened the same way.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { chipsIn, ChatLinks } from '../src/chat-links.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => {
  await page.happyDOM.close()
})

test('a chip is drawn only where its name has room, and one always is', () => {
  expect(chipsIn(72, 6)).toBe(6)
  expect(chipsIn(71, 6)).toBe(5)
  expect(chipsIn(24, 2)).toBe(2)
  expect(chipsIn(20, 6)).toBe(1)
  expect(chipsIn(4, 6)).toBe(1)
  expect(chipsIn(4, 1)).toBe(1)
})

test('what has no room is in the menu, and opens from it', async () => {
  const width = Object.getOwnPropertyDescriptor(page.HTMLElement.prototype, 'clientWidth')
  Object.defineProperty(page.HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => 300,
  })
  const opened: string[] = []
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const links = ['one', 'two', 'three'].map((at) => ({ at, label: `Bot ${at}`, note: '−$8.60' }))
  await act(async () => root.render(<ChatLinks links={links} open={({ at }) => opened.push(at)} />))
  expect([...host.querySelectorAll('.lx-chip-name')].map((n) => n.textContent)).toEqual(['Bot one'])
  const more = host.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')
  expect(more?.textContent).toBe('+2')
  await act(async () => more?.click())
  const rows = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
  expect(rows.map((row) => row.textContent)).toEqual(['Bot two−$8.60', 'Bot three−$8.60'])
  await act(async () => rows[1]?.click())
  expect(opened).toEqual(['three'])
  await act(async () => root.unmount())
  if (width) Object.defineProperty(page.HTMLElement.prototype, 'clientWidth', width)
})
