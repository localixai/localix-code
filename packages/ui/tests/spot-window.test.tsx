/**
 * The window over other apps as its page draws it and asks the shell for it (`small-window/spot/spot-window.tsx`): a shelf with the chat beside it, which has the keys only where the
 * person called or pressed it; on a call a bar, behind which the chat goes on.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import type { TurnView } from '@localix-code/contracts'
import { act } from 'react'

import { beginCall, endCall } from '../src/voice/call.ts'
import { openPage } from './support/page.ts'
import { NOW, opened } from './support/spot.ts'
import { drawnSpot, known, PLACE } from './support/spot-drawn.ts'

const page = openPage()
const query = globalThis.matchMedia
globalThis.requestAnimationFrame = (run) => page.requestAnimationFrame(run) as unknown as number
globalThis.cancelAnimationFrame = (at) => page.cancelAnimationFrame(at as never)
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

const chat = () => document.querySelector('.lx-shelf-chat .lx-spot-open')
/** The pane beside the shelf is a chat's; one that goes is still drawn for a moment. */
const isChat = () => document.querySelector('.lx-shelf-card')?.hasAttribute('data-chat') === true
const shelf = () => document.querySelector('.lx-shelf')
const marks = () =>
  [...document.querySelectorAll('.lx-shelf-one')].map((mark) => mark.getAttribute('aria-label'))
const mark = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('.lx-shelf-one')].find((each) =>
    each.getAttribute('aria-label')?.startsWith(name),
  )
const over = () => new page.MouseEvent('pointerover', { bubbles: true }) as unknown as Event
const press = (at: HTMLElement | null | undefined) =>
  act(async () => {
    at?.dispatchEvent(new page.MouseEvent('pointerdown', { bubbles: true }) as unknown as Event)
    at?.click()
  })

test('called, the chat is beside the shelf with the keys, and left it goes back into that', async () => {
  const { calls, keys, talk, stood } = await drawn()
  expect([shelf() !== null, chat() !== null, stood()?.open]).toEqual([true, false, false])
  await calls(1)
  expect([chat() !== null, keys(), stood()?.open]).toEqual([true, true, true])
  await act(async () => talk.leave())
  expect([keys(), stood()?.open]).toEqual([false, false])
})

test('looked at by the pointer it has no keys, and pressed it has', async () => {
  const { tells, keys, talk } = await drawn()
  await act(async () => talk.peeks('s1'))
  await tells({ ...opened(1, 'pointed'), now: { ...NOW, session: null } })
  expect([chat() !== null, keys()]).toEqual([true, false])
  await press(document.querySelector<HTMLElement>('.lx-spot'))
  expect(keys()).toBe(true)
})

const told = (type: string, other: Element | null) =>
  new page.MouseEvent(type, { bubbles: true, relatedTarget: other as never }) as unknown as Event
/** The pointer goes from one element to another, null out of the page, and stays there for longer than it takes to leave. */
const goes = async (from: Element | null, to: Element | null) => {
  await act(async () => void from?.dispatchEvent(told('pointerout', to)))
  await act(async () => void to?.dispatchEvent(told('pointerover', from)))
  await act(async () => Bun.sleep(700))
}

test('the chat stays for as long as the pointer is on it, with nothing pressed, and goes as that leaves', async () => {
  const { tells, asks } = await drawn()
  const body = document.querySelector('.lx-shelf-body > path')
  await goes(null, body)
  await asks()
  const way = mark('Dogs') ?? null
  await goes(body, way)
  await tells({ ...opened(1, 'pointed'), now: { ...NOW, session: known('s1') } })
  expect(isChat()).toBe(true)
  const words = document.querySelector('.lx-spot-open .lx-spot-head')
  await goes(way, words)
  expect(isChat()).toBe(true)
  await goes(words, document.querySelector('.lx-spot-open .lx-composer'))
  expect(isChat()).toBe(true)
  await goes(document.querySelector('.lx-spot-open .lx-composer'), null)
  expect(isChat()).toBe(false)
})

test('what was under the pointer is drawn anew, and the chat goes as that leaves all the same', async () => {
  const { tells, asks } = await drawn()
  const body = document.querySelector('.lx-shelf-body > path')
  await asks()
  const way = mark('Dogs') ?? null
  await goes(null, body)
  await goes(body, way)
  await tells({ ...opened(1, 'pointed'), now: { ...NOW, session: known('s1') } })
  const line = document.querySelector('.lx-spot')?.appendChild(document.createElement('p')) ?? null
  await goes(way, line)
  line?.remove()
  // Nothing says that it was left: only what the pointer is over now does.
  await goes(null, document.querySelector('.lx-spot-room'))
  expect(isChat()).toBe(false)
})

/** A file is dragged there. */
const drag = (type: string) =>
  Object.assign(
    new page.MouseEvent(type, { bubbles: true, cancelable: true }) as unknown as Event,
    { dataTransfer: { types: ['Files'], files: [], getData: () => '' } },
  )

test('a file brought over a mark has that one’s chat come out, and let go on the mark it is in that chat', async () => {
  const { tells, talk, called, asks } = await drawn()
  await asks()
  const dogs = mark('Dogs')
  const body = document.querySelector('.lx-shelf-body > path')
  await goes(null, body)
  await act(async () => void dogs?.dispatchEvent(drag('dragenter')))
  await act(async () => Bun.sleep(300))
  expect(called.at(-1)).toBe('open to look')
  await tells({ ...opened(1, 'pointed'), now: { ...NOW, session: known('s1') } })
  expect(String(talk.state().now?.session)).toBe('s2')
  // What is over the mark may be let go there from now on.
  const taken = drag('dragover')
  await act(async () => void mark('Dogs')?.dispatchEvent(taken))
  expect(taken.defaultPrevented).toBe(true)
  const other = drag('dragover')
  await act(async () => void mark('New Session')?.dispatchEvent(other))
  expect(other.defaultPrevented).toBe(false)
})

test('a button pressed in it does not hold it, and its field does', async () => {
  const { tells, talk } = await drawn()
  await act(async () => talk.peeks('s1'))
  await tells({ ...opened(1, 'pointed'), now: { ...NOW, session: known('s1') } })
  await press(document.querySelector<HTMLElement>('.lx-spot-head'))
  await act(async () => talk.unpeeks())
  expect(isChat()).toBe(false)
  await act(async () => talk.peeks('s1'))
  await tells({ ...opened(2, 'pointed'), now: { ...NOW, session: known('s1') } })
  await press(document.querySelector<HTMLElement>('.lx-spot-open .lx-composer'))
  await act(async () => talk.unpeeks())
  expect(isChat()).toBe(true)
})

test('a question answered in it does not hold it either', async () => {
  const { tells, talk, asksHere } = await drawn()
  await act(async () => talk.peeks('s1'))
  await tells({ ...opened(1, 'pointed'), now: { ...NOW, session: known('s1') } })
  await asksHere()
  const allow = [...document.querySelectorAll<HTMLElement>('.lx-spot button')].find((each) =>
    /Yes|Allow/.test(each.textContent ?? ''),
  )
  expect(allow !== undefined).toBe(true)
  await press(allow)
  await act(async () => talk.unpeeks())
  expect(isChat()).toBe(false)
})

test('the head of a chat at work has no spinner: its ring on the shelf turns, and Stop stands at the field', async () => {
  const { calls } = await drawn('running')
  await calls(1)
  expect(document.querySelector('.lx-spot-head') !== null).toBe(true)
  expect(document.querySelectorAll('.lx-spot-head .lx-spinner').length).toBe(0)
})

test('a call begun in the open chat leaves it open, and left it is a bar, the chat going on behind it', async () => {
  const { calls, keys, talk } = await drawn()
  await calls(1)
  const before = document.querySelector('.lx-spot-open')
  await act(async () => beginCall(known('s1')))
  expect([isChat(), keys()]).toEqual([true, true])
  await act(async () => talk.leave())
  expect([isChat(), document.querySelector('.lx-shelf-live') !== null, keys()]).toEqual([
    false,
    true,
    false,
  ])
  expect(document.querySelector('.lx-spot-open') === before).toBe(true)
})

test('the chat behind the bar is looked at by the pointer, with no keys, and goes back as that leaves', async () => {
  const { calls, keys, talk, called } = await drawn()
  await calls(1)
  await act(async () => beginCall(known('s1')))
  await act(async () => talk.leave())
  const before = document.querySelector('.lx-spot-open')
  // Just put away it is not wanted back at once.
  await act(async () => Bun.sleep(650))
  const wave = document.querySelector<HTMLElement>('.lx-shelf-one')
  await act(async () => {
    document.querySelector('.lx-shelf-body > path')?.dispatchEvent(over())
    await Bun.sleep(150)
  })
  await act(async () => {
    wave?.dispatchEvent(over())
  })
  await act(async () => Bun.sleep(200))
  expect([isChat(), keys()]).toEqual([true, false])
  await act(async () => talk.unpeeks())
  expect([isChat(), talk.state().stage]).toEqual([false, 'open'])
  expect(document.querySelector('.lx-spot-open') === before).toBe(true)
  // At rest it is too narrow to press one of its marks: that opens it.
  await press(wave)
  await press(wave)
  expect(called.at(-1)).toBe('home s1 /w/shop front')
})

test('ended at the bar the call leaves the shelf alone, and opens no chat', async () => {
  const { calls, talk, stood } = await drawn()
  await calls(1)
  await act(async () => beginCall(known('s1')))
  await act(async () => talk.leave())
  await act(async () => endCall())
  expect([talk.state().stage, isChat(), stood()?.open]).toEqual(['gone', false, false])
  // In the open chat it ends and the chat stays.
  await calls(2)
  await act(async () => beginCall(known('s1')))
  await act(async () => endCall())
  expect([talk.state().stage, isChat()]).toEqual(['open', true])
})

test('another chat’s question is a mark of the shelf, and a press has Localix Code show it', async () => {
  const { calls, asks, asksHere, called } = await drawn('running')
  await calls(1)
  await asksHere()
  await asks()
  expect(marks().some((name) => name?.startsWith('Dogs'))).toBe(true)
  await press(mark('Dogs'))
  expect(called.at(-1)).toBe('home s2 /w/shop front')
})

test('before the shell has said where, nothing is drawn', async () => {
  const at = await drawnSpot('idle', null, null)
  ;({ stop } = at)
  expect(shelf() === null).toBe(true)
  await at.tells({ kind: 'place', place: PLACE })
  expect(shelf() === null).toBe(false)
})

test('with no chat on this computer yet there is no shelf, and with the first one there is', async () => {
  const { store } = await drawn()
  const { sessions } = store.snapshot().view
  const lists = (rows: typeof sessions) =>
    act(async () =>
      store.receive({ type: 'ops', ops: [{ op: 'sessions', rows, listing: 'complete' }] }),
    )
  await lists([])
  expect(shelf() === null).toBe(true)
  await lists(sessions)
  expect(shelf() === null).toBe(false)
})
