/** Bytes that move with no whole message to show for it (`browser/moving.ts`): said now and then,
 *  and at once as much begins or ends waiting to go; whole messages speak for themselves. */
import { expect, test } from 'bun:test'

import type { Moved } from '../src/browser/moving.ts'
import { Moving } from '../src/browser/moving.ts'

test('parts of a long message are said now and then, whole ones never', () => {
  const said: Moved[] = []
  let now = 0
  const moving = new Moving(
    (moved) => said.push(moved),
    () => now,
  )
  for (; now < 2_000; now += 100) moving.came(false, 0)
  expect(said).toHaveLength(4)
  for (; now < 4_000; now += 100) moving.came(true, 0)
  expect(said).toHaveLength(4)
})

test('a long message on its way is said as it begins, and as the machine took it', () => {
  const said: Moved[] = []
  const moving = new Moving((moved) => said.push(moved))
  moving.goes(1_000)
  moving.goes(3_000_000)
  moving.goes(2_900_000)
  moving.came(true, 0)
  expect(said).toEqual([
    { came: false, busy: true },
    { came: true, busy: false },
  ])
})
