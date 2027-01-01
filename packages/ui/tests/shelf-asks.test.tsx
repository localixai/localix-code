/** A question on the shelf: by itself it says only what is asked, all of it unfolds to who comes to it, and on a call the bar itself asks. */
import { afterAll, expect, test } from 'bun:test'
import type { ComponentProps } from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { OnCall, ShelfItem } from '../src/shelf/shelf-item.ts'
import { Shelf } from '../src/shelf/shelf.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
globalThis.requestAnimationFrame = (run) => page.requestAnimationFrame(run) as unknown as number
globalThis.cancelAnimationFrame = (at) => page.cancelAnimationFrame(at as never)
afterAll(() => page.close())

const did: string[] = []
const led = { of: undefined, svg: null }
const LONG: ShelfItem = {
  id: 'a',
  name: 'Release',
  is: 'asks',
  says: 'Run a command of 9 lines?',
  led,
  asks: <p>All nine lines</p>,
}
const SHORT: ShelfItem = {
  ...LONG,
  says: 'Push to main?',
  asks: undefined,
  answers: { yes: 'Allow', say: (is) => void did.push(is ? 'yes' : 'no') },
}

const call = (item: ShelfItem): OnCall => ({
  of: item.id,
  name: item.name,
  phase: 'works',
  clock: '0:12',
  says: 'Something said before',
  isHeard: false,
  item,
  asks: item,
  hold: () => {},
  end: () => {},
})

async function shelf(props: Partial<ComponentProps<typeof Shelf>>) {
  did.length = 0
  document.body.innerHTML = '<div></div>'
  const root = createRoot(document.body.firstElementChild as Element)
  await act(async () =>
    root.render(<Shelf items={[]} edge="right" pick={() => {}} open={() => {}} {...props} />),
  )
  return () => act(async () => root.unmount())
}

const says = (words: string) =>
  document.querySelector('.lx-shelf-card')?.textContent?.includes(words)

test('a long question looks out with its gist, and is there whole once somebody comes to it', async () => {
  const ends = await shelf({ items: [LONG], news: { id: 'a', asks: true } })
  expect(says('Run a command of 9 lines?')).toBe(true)
  expect(says('All nine lines')).toBe(false)
  await act(async () => {
    const mark = document.querySelector('.lx-shelf-one')
    mark?.dispatchEvent(new page.MouseEvent('pointerover', { bubbles: true }) as unknown as Event)
  })
  expect(says('All nine lines')).toBe(true)
  await ends()
})

test('on a call the bar asks, before anything that is said, and is answered there', async () => {
  const ends = await shelf({ items: [SHORT], call: call(SHORT) })
  expect(says('Push to main?')).toBe(true)
  expect(says('Say yes or no')).toBe(true)
  expect(says('Something said before')).toBe(false)
  await act(async () => document.querySelector<HTMLElement>('.lx-shelf-answer[data-yes]')?.click())
  expect(did).toEqual(['yes'])
  await ends()
})

test('a question on a call that a yes does not answer is not said to be answered so', async () => {
  const ends = await shelf({ items: [LONG], call: call(LONG) })
  expect(says('Run a command of 9 lines?')).toBe(true)
  expect(says('Say yes or no')).toBe(false)
  await ends()
})
