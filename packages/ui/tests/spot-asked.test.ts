/**
 * What a chat asks comes to the window over other apps from any chat of this computer: it is brought
 * here with its question, stands over the folded window until it is answered or folded away, and what
 * is to be written goes to that very chat, opened over the app in front.
 */
import { afterEach, expect, test } from 'bun:test'

import type { SessionView } from '@localix-code/contracts'

import { askHands, dropHandsAsk, handsAskNow } from '../src/spot/hands-ask.ts'
import { askIn, othersAsking } from '../src/spot/spot-asked.ts'
import { LOOK, NOW, opened } from './support/spot.ts'
import { begun, turn } from './support/spot-begun.ts'

afterEach(() => dropHandsAsk('far'))

const waits = { id: 'far', turn: 'waiting', cwd: '/w/atlas' } as const
const asksOf = (id: string) => ({ asks: [{ id }] }) as unknown as Partial<SessionView>

const run = (due: (() => void)[]) => {
  for (const each of due.splice(0)) each()
}

test('a chat that waits asks here too, but for one that stands here or in the stack already', async () => {
  const { store, talk, lists, asks, tell } = begun()
  const asking = () => othersAsking(store.snapshot().view, talk.state()).map(({ id }) => String(id))
  await asks(LOOK, 1, 's1', false)
  lists([waits, { id: 'quiet' }, { id: 'busy', turn: 'running' }, { id: 's1', turn: 'waiting' }])
  expect(asking()).toEqual(['far'])
  tell(opened(LOOK, 2, null))
  talk.pick('far')
  expect(asking()).toEqual([])
})

test('what its agent’s hands ask counts as a question, with its turn still at work', () => {
  const { store, talk, lists } = begun()
  lists([{ ...waits, turn: 'running' }])
  void askHands('far', 'Press “Send” in Mail?', 'Press')
  const { view } = store.snapshot()
  expect(othersAsking(view, talk.state())).toHaveLength(1)
  expect(askIn(view, 'far')).not.toBeNull()
})

test('what the hands ask goes with its turn, though no app was opened for it', async () => {
  const { talk, lists } = begun()
  lists([{ ...waits, turn: 'running' }])
  talk.calls('far', '/w/atlas', false)
  const said = askHands('far', 'Send the letter to Anna?', 'Yes')
  lists([{ ...waits, turn: 'running' }])
  expect(handsAskNow('far')).not.toBeNull()
  // The person has stopped it, and the call waits for their answer still.
  lists([{ ...waits, turn: 'idle' }])
  expect(handsAskNow('far')).toBeNull()
  expect(await said).toBe(false)
})

test('put away, or with notices off, nothing comes unasked', () => {
  const { store, talk, lists } = begun()
  lists([waits])
  const { view } = store.snapshot()
  talk.hide()
  expect(othersAsking(view, talk.state())).toEqual([])
  const off = { ...view, settings: { ...view.settings, notifications: 'off' as const } }
  expect(othersAsking(off, { ...talk.state(), away: false })).toEqual([])
})

test('under a question the pointer unfolds nothing, until it is folded away', () => {
  const { store, tell, talk, lists, opens, tells, due, called } = begun()
  lists([waits])
  opens('far')
  tells('far', asksOf('4'))
  const rests = () => {
    tell({ kind: 'pointed', is: true })
    run(due)
    return called.at(-1)
  }
  expect(rests()).toBeUndefined()
  tell({ kind: 'pointed', is: false })
  run(due)
  talk.coming.later.put(askIn(store.snapshot().view, 'far'))
  expect(rests()).toBe('open null unasked')
})

test('the next question is another one, though the last was folded away', () => {
  const { store, talk, lists, opens, tells } = begun()
  lists([waits])
  opens('far')
  tells('far', asksOf('4'))
  const now = () => askIn(store.snapshot().view, 'far')
  talk.coming.later.put(now())
  tells('far', asksOf('5'))
  expect(talk.coming.later.now()).not.toContain(now())
})

test('one that is to be written to opens over the app in front, with the keys and its question', () => {
  const { tell, talk, lists, opens, tells, called } = begun()
  lists([waits])
  opens('far')
  tells('far', { ...turn('running'), ...asksOf('4') })
  tell({ kind: 'now', now: NOW })
  talk.pick('far')
  expect(called.at(-1)).toBe('open null')
  tell(opened(LOOK, 3))
  expect([String(talk.state().session), talk.state().now?.folder]).toEqual(['far', '/w/atlas'])
})
