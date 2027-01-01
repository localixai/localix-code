/**
 * The way between Localix Code's window and the small window: come back, the person has the chat here that they
 * were at there, its window lands on the chat's field once that is drawn, and what is half written comes along.
 */
import { expect, test } from 'bun:test'

import type { SmallWindowPlace } from '../src/small-window/port.ts'
import { NEW_CHAT_DRAFT } from '../src/workspace/new-work.ts'
import { followDraftWay } from '../src/small-window/draft-way.ts'
import { placeIn } from '../src/small-window/chat-place.ts'
import { followSmallWindowWay } from '../src/small-window/window-way.ts'
import { channels } from './support/channel.ts'
import { machine } from './support/spot.ts'
import { fakeSmallWindow } from './support/small-window.ts'

const AT: SmallWindowPlace = { x: 1, y: 2, width: 3, height: 4 }

function way(place: () => SmallWindowPlace | null = () => AT) {
  const at = machine()
  const shell = fakeSmallWindow()
  const front = new EventTarget()
  const went: unknown[] = []
  followSmallWindowWay(at.store, shell.port, {
    goes: (...to) => void went.push(to),
    front,
    place,
    later: (run) => run(),
  })
  const home = (session: string | null) =>
    shell.tells({ kind: 'home', session: session as never, folder: '/w/shop' })
  return { ...at, ...shell, front, went, home }
}

test('the chat they were at in the small window is shown here, and its window lands on it', () => {
  const { home, went, of: _, called } = way()
  home('c1')
  expect(went).toEqual([['c1', '/w/shop']])
  expect(called).toEqual([['lands', AT]])
})

test('the chat that is open here already is not gone to again', () => {
  const { opens, home, went } = way()
  opens('c1')
  home('c1')
  expect(went).toEqual([])
})

test('a new chat they wrote in there is the new one here', () => {
  const { opens, home, went, front } = way()
  opens('c1')
  front.dispatchEvent(new Event('blur'))
  home(null)
  expect(went).toEqual([[null, '/w/shop']])
})

test('its place is waited for while the chat is still being drawn, and not for ever', () => {
  let looks = 0
  const late = way(() => ((looks += 1) > 3 ? AT : null))
  late.home('c1')
  expect(late.called).toEqual([['lands', AT]])
  const never = way(() => null)
  never.home('c1')
  expect(never.called).toEqual([['lands', null]])
})

test('another chat they chose here on the way is what they came for', () => {
  const { front, opens, home, went, called } = way()
  opens('c1')
  front.dispatchEvent(new Event('blur'))
  opens('c2')
  home('c3')
  expect(went).toEqual([])
  expect(called).toEqual([['lands', null]])
})

test('the small window is as wide as its own window where it comes out of a wide field', () => {
  expect(placeIn({ x: 100, y: 5, width: 800, height: 90 })).toEqual({
    x: 260,
    y: 5,
    width: 480,
    height: 90,
  })
  expect(placeIn({ x: 10, y: 5, width: 300, height: 90 }).width).toBe(300)
})

const later = () => () => undefined

/** Pages of one app: what one says all the others hear. */
function pages() {
  const channel = channels()
  return (from: 'code' | 'small', chat: string | null) => {
    const at = machine()
    const front = new EventTarget()
    let before = chat
    followDraftWay(at.store.host, channel(), { from, chat: () => before, front, later })
    const turns = (next: string | null) => {
      before = next
    }
    return { ...at, turns, leaves: () => front.dispatchEvent(new Event('blur')) }
  }
}

test('half written words go with the chat, there and back, and are gone once sent', () => {
  const page = pages()
  const code = page('code', 'c1')
  const small = page('small', 'c1')
  code.writes('c1', 'half a')
  code.leaves()
  expect(small.written('c1')).toBe('half a')
  small.writes('c1', 'half a thought')
  small.leaves()
  expect(code.written('c1')).toBe('half a thought')
  small.writes('c1', '')
  small.leaves()
  expect(code.written('c1')).toBe('')
})

test('words struck out just before another chat is gone to are struck out there too', () => {
  const page = pages()
  const code = page('code', 'c1')
  const small = page('small', 'c1')
  code.writes('c1', 'half a')
  code.leaves()
  small.writes('c1', '')
  small.turns(null)
  small.leaves()
  expect(code.written('c1')).toBe('')
})

test('a window that was never in front takes a new chat’s words too, and does not strike them out', () => {
  const page = pages()
  const code = page('code', null)
  const small = page('small', null)
  small.writes(NEW_CHAT_DRAFT, 'half a thought')
  small.leaves()
  expect(code.written(NEW_CHAT_DRAFT)).toBe('half a thought')
  code.leaves()
  expect(small.written(NEW_CHAT_DRAFT)).toBe('half a thought')
})

test('a new chat’s words come back to the window they were left in alone', () => {
  const page = pages()
  const [first, last] = [page('code', null), page('code', null)]
  const small = page('small', null)
  first.writes(NEW_CHAT_DRAFT, 'of the first')
  first.leaves()
  last.writes(NEW_CHAT_DRAFT, 'of the last')
  last.leaves()
  small.writes(NEW_CHAT_DRAFT, 'of the last, and more')
  small.leaves()
  expect([first, last].map((each) => each.written(NEW_CHAT_DRAFT))).toEqual([
    'of the first',
    'of the last, and more',
  ])
})

test('a window with nothing written in its new chat strikes out no words in the small window as it is left', () => {
  const page = pages()
  const [first, last] = [page('code', null), page('code', null)]
  const small = page('small', null)
  last.leaves()
  small.writes(NEW_CHAT_DRAFT, 'half a thought')
  small.leaves()
  // They look something up in the other window, and come back.
  first.leaves()
  expect(small.written(NEW_CHAT_DRAFT)).toBe('half a thought')
  // From then on the words are with the window they were in last.
  small.writes(NEW_CHAT_DRAFT, 'half a thought, and more')
  small.leaves()
  expect(first.written(NEW_CHAT_DRAFT)).toBe('half a thought, and more')
  // Struck out there, they are struck out in the small window too.
  first.writes(NEW_CHAT_DRAFT, '')
  first.leaves()
  expect(small.written(NEW_CHAT_DRAFT)).toBe('')
})
