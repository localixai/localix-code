/**
 * The hand's cues as the page's store changes: each open chat's own change plays its own, a chat
 * nothing happened to plays nothing, and an agent's step plays nothing either (the hand is not
 * buzzed while the person only reads).
 */
import { afterAll, beforeEach, expect, test } from 'bun:test'

import type { Item, SessionId, SessionView, TurnState } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { watchCues } from '../src/lib/cue-watch.ts'
import { type HandTouch, setTouchPlayer } from '../src/lib/feel.ts'
import { createPageStore } from '../src/page/store.ts'
import { text, tool, user } from './support/items.ts'

const felt: HandTouch[] = []
setTouchPlayer((touch) => void felt.push(touch))
afterAll(() => setTouchPlayer(() => undefined))
beforeEach(() => void felt.splice(0))
// The store tells its readers on the next frame; here at once.
Object.assign(globalThis, { requestAnimationFrame: (run: () => void) => (run(), null) })

const chat = (id: string, turn: TurnState, items: readonly Item[]): SessionView =>
  ({
    id: sessionId(id) as SessionId,
    items,
    asks: [],
    turn: { state: turn, since: null, stopReason: turn === 'idle' ? 'end_turn' : null },
  }) as unknown as SessionView

test('each open chat is felt by its own change alone, through the whole of a turn', () => {
  const store = createPageStore({ post: () => undefined, saved: null, save: () => undefined })
  const show = (...chats: readonly SessionView[]) => {
    const open = Object.fromEntries(chats.map((one) => [one.id, one]))
    store.receive({ type: 'ops', ops: [{ op: 'snapshot', state: { ...EMPTY_STATE, open } }] })
    return felt.splice(0)
  }
  const quiet = chat('quiet', 'idle', [text('old')])
  show(quiet, chat('live', 'idle', [text('first')]))
  const stop = watchCues(store)
  expect(felt).toEqual([])

  const asked = [text('first'), user('go')]
  expect(show(quiet, chat('live', 'running', asked))).toEqual([])
  // Its agent's steps play nothing; nor does the other chat's change of nothing.
  const worked = [...asked, tool('t1'), tool('t2')]
  expect(show(quiet, chat('live', 'running', worked))).toEqual([])
  expect(show(quiet, chat('live', 'running', [...worked, text('a')]))).toEqual(['reply'])
  expect(show(quiet, chat('live', 'running', [...worked, text('a'), text('b')]))).toEqual([])
  expect(show(quiet, chat('live', 'idle', [...worked, text('a'), text('b')]))).toEqual(['done'])

  // The chat left quiet all that while is felt as its own turn begins.
  const other = chat('live', 'idle', [...worked, text('a'), text('b')])
  expect(show(chat('quiet', 'running', [text('old')]), other)).toEqual([])
  expect(show(chat('quiet', 'running', [text('old'), text('new')]), other)).toEqual(['reply'])
  stop()
})
