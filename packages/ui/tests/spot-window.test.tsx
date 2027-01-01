/**
 * The keys of the window over other apps as its page asks the shell for them (`spot/spot-window.tsx`): a line that says why it could
 * not open folds by the keys every window folds by, and a question from another chat has them once the person has called the
 * window to it, whatever stands under it: that line, a call's card or an agent at work. Nobody else is given them.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import type { TurnView } from '@localix-code/contracts'
import { act } from 'react'

import { beginCall, callNow, endCall, shrinkCall } from '../src/voice/call.ts'
import { MEANT_AFTER } from '../src/lib/meant.ts'
import { openPage } from './support/page.ts'
import { drawnSpot, known } from './support/spot-drawn.ts'
import { LOOK } from './support/spot.ts'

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

test('a line that says why it could not open has the keys, and Escape folds it', async () => {
  for (const why of ['reads', 'closed', 'silent'] as const) {
    const { talk, tells, keys } = await drawn()
    await tells({ kind: 'refused', why })
    expect([why, keys()]).toEqual([why, true])
    await comes()
    await key('Escape')
    expect([why, talk.state().stage]).toEqual([why, 'gone'])
    await act(async () => stop())
  }
})

test('the shortcut folds that line at once on a call too, which goes along with the person', async () => {
  const { talk, tells, called, due } = await drawn()
  await act(async () => beginCall(known('s1')))
  await tells({ kind: 'refused', why: 'closed' })
  await tells({ kind: 'closed' })
  expect([talk.state().stage, callNow()?.held]).toEqual(['gone', true])
  for (const each of due.splice(0)) each()
  expect(called).toContain('open null unasked')
})

test('a command of the app is looked for in the menu of the window, unfolded from a call’s card', async () => {
  const { talk, calls } = await drawn()
  await calls(1)
  await act(async () => {
    beginCall(known('s1'))
    shrinkCall(true)
  })
  expect(document.querySelector('.lx-menu-panel')).toBeNull()
  await act(async () => talk.press('command'))
  expect(document.querySelector('.lx-menu-panel')?.getAttribute('aria-label')).toBe(
    'More to Do Here',
  )
  expect([talk.state().finds, callNow()?.small]).toEqual([null, false])
})

test('an app that never answers is said so under a message that is half written', async () => {
  const late = { ...LOOK, text: '', late: true }
  const at = await drawnSpot('idle', null, () => late)
  ;({ stop } = at)
  at.store.host.writeDraft(known('s1'), { text: 'What is', parts: [] })
  await at.calls(1, late)
  expect([
    document.querySelector('.lx-spot-open')?.getAttribute('data-face'),
    document.querySelector('.lx-spot-tells')?.textContent,
  ]).toEqual(['fresh', 'Mail does not answer'])
})

test('a question stands on over that line, and is answered there', async () => {
  const { tells, asks, keys } = await drawn()
  await asks()
  expect([question() !== null, keys()]).toEqual([true, false])
  await tells({ kind: 'refused', why: 'closed' })
  expect(document.querySelector('.lx-spot-refused')).not.toBeNull()
  expect(keys()).toBe(true)
  await comes()
  expect(document.activeElement === question()).toBe(true)
  await stands()
  await key('Escape')
  // No to the question, and not to the line.
  expect([question() === null, document.querySelector('.lx-spot-refused') !== null]).toEqual([
    true,
    true,
  ])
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
