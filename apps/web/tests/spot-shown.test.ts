/** The chats the small window has before the person, as Localix Code's own windows hear of them (`host/spot/spot-shown.ts`). */
import { expect, test } from 'bun:test'

import { channels } from '../../../packages/ui/tests/support/channel.ts'
import { tellsShown, smallWindowShows } from '../src/host/spot/spot-shown.ts'

test('they are heard by a window that opens before it or after, until it goes', () => {
  const channel = channels()
  const [early, card, late] = [channel(), channel(), channel()]
  let chats: readonly string[] = ['c1']
  const before = smallWindowShows(() => true, early)
  let changes = 0
  before.follow(() => void (changes += 1))
  const end = tellsShown(() => chats, card)
  expect([before.has('c1'), before.has('c2'), changes]).toEqual([true, false, 1])
  end.shows()
  expect(changes).toBe(1)
  chats = ['c2']
  end.shows()
  const after = smallWindowShows(() => true, late)
  after.follow(() => undefined)
  expect([before.has('c1'), before.has('c2'), after.has('c2')]).toEqual([false, true, true])
  end.stop()
  expect([before.has('c2'), after.has('c2')]).toEqual([false, false])
})
