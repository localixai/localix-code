/**
 * What the window over other apps showed goes away with it (`small-window/spot/spot-leaves.ts`): as it folds, a picture of it stays for as long
 * as the shell fades the window, read where it was read and out of reach, and the shelf is drawn only then. Nothing stays where
 * another window opens in its place, or where no shell fades anything.
 */
import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { useFolded, usePictured } from '../src/small-window/spot/spot-leaves.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.happyDOM.close())

let root: Root | null = null

beforeEach(() => {
  document.documentElement.dataset['card'] = ''
  Object.assign(page.Element.prototype, { getAnimations: () => [] })
})
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  delete document.documentElement.dataset['card']
  document.body.innerHTML = ''
})

function Open({ says }: { readonly says: string }) {
  const box = usePictured<HTMLDivElement>()
  return (
    <div ref={box} className="open">
      <div className="lx-scroller">{says}</div>
      <button type="button">Send</button>
    </div>
  )
}

/** The chat is still to be fetched. */
const COMING = 'On its way'

function Room({ says }: { readonly says: string | null }) {
  const { room, isFolded } = useFolded(says === null, says === COMING)
  return (
    <div ref={room} className="lx-spot-room">
      {says === null || isFolded ? (
        isFolded && <nav>Shelf</nav>
      ) : (
        <div className="spot">
          <Open key={says} says={says} />
        </div>
      )}
    </div>
  )
}

async function show(says: string | null) {
  root ??= createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () => root?.render(<Room says={says} />))
  return document.querySelector<HTMLElement>('.lx-spot-leaves')
}

const shelf = () => document.querySelector('nav')

test('as the window folds its picture stays while the shell fades it, and then the shelf is there', async () => {
  expect(await show('An answer')).toBeNull()
  const talk = document.querySelector('.lx-scroller')
  if (talk) talk.scrollTop = 120
  const picture = await show(null)
  expect([picture?.textContent, shelf()]).toEqual(['An answerSend', null])
  // On its own ground, by which it looks as it did.
  expect(picture?.classList.contains('spot')).toBe(true)
  expect(picture?.querySelector('.lx-scroller')?.scrollTop).toBe(120)
  expect([picture?.inert, picture?.getAttribute('aria-hidden')]).toEqual([true, 'true'])
  await act(() => Bun.sleep(160))
  expect(document.querySelector('.lx-spot-leaves')).toBeNull()
  expect(shelf()).not.toBeNull()
})

test('opened again before that is over, nothing of it is left and no shelf comes', async () => {
  await show('An answer')
  expect(await show(null)).not.toBeNull()
  expect(await show('Another')).toBeNull()
  await act(() => Bun.sleep(160))
  expect([shelf(), document.querySelector('.spot')?.textContent]).toEqual([null, 'AnotherSend'])
})

test('a window that opens in the place of another leaves no picture, and only the last one leaves', async () => {
  await show('An answer')
  expect(await show('Another')).toBeNull()
  expect((await show(null))?.textContent).toBe('AnotherSend')
})

test('drawn again while it fades, it is the same picture', async () => {
  await show('An answer')
  const picture = await show(null)
  expect(await show(null)).toBe(picture)
})

test('where no shell fades the window the shelf is there at once', async () => {
  delete document.documentElement.dataset['card']
  await show('An answer')
  expect(await show(null)).toBeNull()
  expect(shelf()).not.toBeNull()
})

test('as it opens the shelf stays until its chat has come, and for a moment at most', async () => {
  await show(null)
  await show(COMING)
  expect(shelf()).not.toBeNull()
  await show('An answer')
  expect([shelf(), document.querySelector('.spot')?.textContent]).toEqual([null, 'An answerSend'])
  // From one open chat to another no shelf comes between.
  await show(COMING)
  expect(shelf()).toBeNull()
  await show(null)
  await act(() => Bun.sleep(160))
  await show(COMING)
  await act(() => Bun.sleep(440))
  expect(shelf()).toBeNull()
})
