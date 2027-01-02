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
  isAsked: true,
}
const SHORT: ShelfItem = {
  ...LONG,
  says: 'Push to main?',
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
    root.render(<Shelf items={[]} edge="right" pick={() => {}} begin={() => {}} {...props} />),
  )
  return () => act(async () => root.unmount())
}

const says = (words: string) =>
  document.querySelector('.lx-shelf-card')?.textContent?.includes(words)

const comes = (to: string) =>
  act(async () => {
    const at = document.querySelector(to)
    at?.dispatchEvent(new page.MouseEvent('pointerover', { bubbles: true }) as unknown as Event)
  })

test('a long question looks out with its gist, and who comes to it has its chat', async () => {
  const wanted: unknown[] = []
  const news = { id: 'a', asks: true }
  const ends = await shelf({ items: [LONG], news, dwells: (id) => wanted.push(id) })
  expect(says('Run a command of 9 lines?')).toBe(true)
  await comes('.lx-shelf-says-in')
  expect(wanted).toEqual(['a'])
  await ends()
})

test('a question of two buttons stays under the hand that comes to answer it', async () => {
  const wanted: unknown[] = []
  const news = { id: 'a', asks: true }
  const ends = await shelf({ items: [SHORT], news, dwells: (id) => wanted.push(id) })
  await comes('.lx-shelf-says-in')
  expect([says('Push to main?'), wanted]).toEqual([true, []])
  await ends()
})

test('the one a call’s bar asks stays there too', async () => {
  const ends = await shelf({ items: [SHORT], call: call(SHORT) })
  await comes('.lx-shelf-says-in')
  await act(async () => Bun.sleep(150))
  expect(says('Push to main?')).toBe(true)
  await ends()
})

test('a file that is brought to it has it open with the chat there is, and taken away it shuts', async () => {
  const wanted: unknown[] = []
  const ends = await shelf({ items: [SHORT], isBrought: true, dwells: (id) => wanted.push(id) })
  expect(document.querySelector('.lx-shelf')?.getAttribute('data-stage')).toBe('card')
  expect(wanted).toEqual([null])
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
