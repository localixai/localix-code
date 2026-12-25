/** A drop is one from its beginning to the connection that stands again, whatever each try between
 *  says of itself: what tells the person that it lasts counts from there (`ConnectionView.mending`). */
import { expect, test } from 'bun:test'

import { World } from './support/world.ts'

test('a drop is said to be mended through every try, and no longer', () => {
  const world = new World()
  const mending = () => world.driver.view.connection.mending === true
  expect(mending()).toBe(false)
  world.end('transient')
  for (let second = 0; second < 40; second += 1) {
    expect(mending()).toBe(true)
    // Each try fails as it is made.
    if (world.driver.view.connection.phase === 'starting') world.end('transient')
    world.driver.now += 500
    world.take(world.driver.event({ kind: 'due' }))
  }
  world.pass(60_000)
  expect(world.live).toBe(true)
  expect(mending()).toBe(false)
})

test('one given up is not', () => {
  const world = new World()
  world.end('trust')
  expect(world.driver.view.connection.mending).toBeUndefined()
})
