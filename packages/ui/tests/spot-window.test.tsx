/**
 * The keys of the window over other apps as its page asks the shell for them (`small-window/spot/spot-window.tsx`): a question from another chat
 * has them once the person has called the window to it, whatever stands under it: a call's card or an agent at work. Nobody else
 * is given them.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import type { TurnView } from '@localix-code/contracts'
import { act } from 'react'

import { beginCall, endCall, shrinkCall } from '../src/voice/call.ts'
import { MEANT_AFTER } from '../src/lib/meant.ts'
import { openPage } from './support/page.ts'
import { drawnSpot, known } from './support/spot-drawn.ts'

const page = openPage()
const query = globalThis.matchMedia
globalThis.matchMedia = page.matchMedia.bind(page) as unknown as typeof matchMedia
page.Element.prototype.getBoundingClientRect = () => ({ width: 300, height: 60 }) as never

let stop = () => {}
afterEach(async () => {
  await act(async () => {
    stop()
    endCall()
  })
  document.body.innerHTML = ''
})
afterAll(async () => {
  globalThis.matchMedia = query
  await page.happyDOM.close()
})

/** The window as the page draws it, until the test is over. */
async function drawn(turn: TurnView['state'] = 'idle') {
  const at = await drawnSpot(turn)
  ;({ stop } = at)
  return at
}

const question = () => document.querySelector<HTMLElement>('.lx-spot-ask .lx-ask')
const key = (name: string) =>
  act(async () => {
    const event = new page.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })
    ;(document.activeElement ?? document.body).dispatchEvent(event as unknown as Event)
  })
/** A question takes no answer in its first moment (`lib/meant.ts`). */
const stands = () => act(() => Bun.sleep(MEANT_AFTER + 20))
/** The system gives this window the keys, and its web view puts them on the first button. */
const comes = () =>
  act(async () => {
    document.querySelector('button')?.focus()
    window.dispatchEvent(new page.Event('focus') as unknown as Event)
  })

test('called to a question, a call’s card has the keys for as long as that stands', async () => {
  const { calls, asks, keys } = await drawn()
  await calls(1)
  await act(async () => {
    beginCall(known('s1'))
    shrinkCall(true)
  })
  expect(keys()).toBe(false)
  // It comes while they type in their app.
  await asks()
  expect([question() !== null, keys()]).toEqual([true, false])
  await calls(2)
  expect(keys()).toBe(true)
  await comes()
  expect(document.activeElement === question()).toBe(true)
  await stands()
  await key('Escape')
  expect([question() === null, keys()]).toEqual([true, false])
})

test('called to a question over an agent at work, the question has the keys', async () => {
  const { calls, asks } = await drawn('running')
  await asks()
  await calls(1)
  await comes()
  expect(document.activeElement === question()).toBe(true)
})

test('while the open chat asks, another chat’s question waits by its mark until it is pressed', async () => {
  const { calls, asks, asksHere } = await drawn('running')
  await calls(1)
  await asksHere()
  await asks()
  expect(question()).toBeNull()
  const waits = document.querySelector<HTMLElement>('.lx-spot-others .lx-spot-small')
  expect(waits?.getAttribute('aria-label')).toBe('Dogs: Asks you')
  await act(async () => waits?.click())
  expect(question()).not.toBeNull()
})
