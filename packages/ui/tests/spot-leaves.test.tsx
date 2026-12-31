/**
 * What the window over other apps showed goes away with it (`spot/spot-leaves.ts`): as it folds, a picture of it stays under the
 * button for as long as the shell cuts the window down, read where it was read and out of reach. Nothing stays where another
 * window opens in its place, where less motion is asked for, or where no shell cuts anything.
 */
import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test'
import { act, useRef } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { useLeaves, usePictured } from '../src/spot/spot-leaves.ts'
import { openPage } from './support/page.ts'

const page = openPage()
const query = globalThis.matchMedia
afterAll(async () => {
  globalThis.matchMedia = query
  await page.happyDOM.close()
})

/** The fade the picture was given, which the test brings to its end. */
let fade: { onfinish: (() => void) | null; readonly ms: unknown } | null = null
let calm = false
let root: Root | null = null

beforeEach(() => {
  document.documentElement.dataset['card'] = ''
  globalThis.matchMedia = ((asked: string) => ({
    matches: calm && asked.includes('reduced-motion'),
  })) as never
  Object.assign(page.Element.prototype, {
    animate: (_: unknown, { duration }: { duration: unknown }) =>
      (fade = { onfinish: null, ms: duration }),
    getAnimations: () => [],
  })
})
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  fade = null
  calm = false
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

function Room({ says }: { readonly says: string | null }) {
  const box = useRef<HTMLDivElement>(null)
  useLeaves(box, says === null)
  return (
    <div ref={box} className="lx-spot-room">
      <div className="spot">
        {says === null ? <button type="button">Wing</button> : <Open key={says} says={says} />}
      </div>
    </div>
  )
}

async function show(says: string | null) {
  root ??= createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () => root?.render(<Room says={says} />))
  return document.querySelector<HTMLElement>('.lx-spot-leaves')
}

test('as the window folds its picture stays under the button, and is gone with the fade', async () => {
  expect(await show('An answer')).toBeNull()
  const talk = document.querySelector('.lx-scroller')
  if (talk) talk.scrollTop = 120
  const picture = await show(null)
  expect(picture?.textContent).toBe('An answerSend')
  // On its own ground, by which it looks as it did.
  expect(picture?.classList.contains('spot')).toBe(true)
  expect(picture?.firstElementChild?.className).toBe('open')
  expect(picture?.querySelector('.lx-scroller')?.scrollTop).toBe(120)
  expect(picture?.inert).toBe(true)
  expect(picture?.getAttribute('aria-hidden')).toBe('true')
  // The button is after it, and so over it.
  expect(picture?.nextElementSibling?.textContent).toBe('Wing')
  expect(fade?.ms).toBe(200)
  fade?.onfinish?.()
  expect(document.querySelector('.lx-spot-leaves')).toBeNull()
})

test('opened again before that is over, nothing of it is left', async () => {
  await show('An answer')
  expect(await show(null)).not.toBeNull()
  expect(await show('Another')).toBeNull()
})

test('a window that opens in the place of another leaves no picture', async () => {
  await show('An answer')
  expect(await show('Another')).toBeNull()
  expect(document.querySelector('.spot')?.textContent).toBe('AnotherSend')
})

test('what was replaced by another before it folded is not what leaves', async () => {
  await show('An answer')
  await show('Another')
  expect((await show(null))?.textContent).toBe('AnotherSend')
})

test('drawn again while it fades, the button has it still', async () => {
  await show('An answer')
  const picture = await show(null)
  expect(await show(null)).toBe(picture)
})

test('with less motion, and where no shell cuts the window, nothing stays', async () => {
  calm = true
  await show('An answer')
  expect(await show(null)).toBeNull()
  calm = false
  delete document.documentElement.dataset['card']
  await show('Another')
  expect(await show(null)).toBeNull()
})
