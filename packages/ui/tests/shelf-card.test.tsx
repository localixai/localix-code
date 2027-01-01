/** What the shelf's card does by a press: the words lead to the chat, and a question is answered and work is ended from where the person is. */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { ShelfItem } from '../src/shelf/shelf-item.ts'
import { Shelf } from '../src/shelf/shelf.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
globalThis.requestAnimationFrame = (run) => page.requestAnimationFrame(run) as unknown as number
globalThis.cancelAnimationFrame = (at) => page.cancelAnimationFrame(at as never)
afterAll(() => page.close())

const did: string[] = []
const led = { of: undefined, svg: null, picture: null }
const ITEMS: readonly ShelfItem[] = [
  { id: 'a', name: 'Build', is: 'works', says: 'Testing', led, stop: () => void did.push('stop') },
  {
    id: 'b',
    name: 'Release',
    is: 'asks',
    says: 'Push to main?',
    led,
    answers: { yes: 'Allow', say: (is) => void did.push(is ? 'yes' : 'no') },
  },
]

const press = (name: string) =>
  act(async () => {
    const all = [...document.querySelectorAll('button')]
    all
      .find((each) => (each.getAttribute('aria-label') ?? each.textContent)?.startsWith(name))
      ?.click()
  })

/** The shelf held open, its card that of the session that has news. */
async function card(id: string) {
  did.length = 0
  document.body.innerHTML = '<div></div>'
  const root = createRoot(document.body.firstElementChild as Element)
  await act(async () =>
    root.render(
      <Shelf
        items={ITEMS}
        edge="right"
        held="card"
        news={{ id }}
        pick={(one) => did.push(`pick ${one}`)}
        open={() => did.push('open')}
      />,
    ),
  )
  return () => act(async () => root.unmount())
}

test('a question is answered from the card, a yes and a no', async () => {
  const ends = await card('b')
  await press('Allow')
  await press('Don’t')
  expect(did).toEqual(['yes', 'no'])
  await ends()
})

test('work is ended from the card, and its words lead to the chat', async () => {
  const ends = await card('a')
  await press('Stop Build')
  await press('BuildTesting')
  await press('Open Chat')
  expect(did).toEqual(['stop', 'pick a', 'open'])
  await ends()
})

/** The first of them gets the focus, in a window that has the keys or has not: how far the shelf is open then. */
const focused = async (hasKeys: boolean) => {
  document.hasFocus = () => hasKeys
  await act(async () => document.querySelector<HTMLElement>('.lx-shelf-one')?.focus())
  return document.querySelector('.lx-shelf')?.getAttribute('data-stage')
}

test('a focus in a window that has no keys opens nothing, and the keys open all of it', async () => {
  document.body.innerHTML = '<div></div>'
  const root = createRoot(document.body.firstElementChild as Element)
  const draws = (key: number) =>
    act(async () =>
      root.render(<Shelf key={key} items={ITEMS} edge="right" pick={() => {}} open={() => {}} />),
    )
  await draws(1)
  expect(await focused(false)).toBe('rest')
  await draws(2)
  expect(await focused(true)).toBe('card')
  await act(async () => root.unmount())
})
