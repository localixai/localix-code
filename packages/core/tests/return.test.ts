/**
 * Coming back to the app, lived through on a clock of its own (TERM-160): the core with a model of
 * its host, its relay and its machine. The page is hidden, frozen and shown; what a thaw brings (the
 * page shown, the network, the dead stream's close, what it had brought before) comes in every
 * order; the token is fresh or has run out; localixd is the same or was started anew. Each time the
 * chat is live again by itself, with no page over it and no press, and a hidden page asks nothing.
 */
import { describe, expect, test } from 'bun:test'

import { RELEASE_MS, SILENCE_MS, WATCHED_SILENCE_MS } from '../src/due.ts'
import { Driver, SID } from './support/driver.ts'
import { ANSWER_CHUNK, CREATED } from './support/fixtures.ts'
import { ANSWER_MS, MAKE_MS, TICKET_MS, World } from './support/world.ts'

/** Every order of `these`. */
const orders = <T>(these: readonly T[]): T[][] =>
  these.length === 0
    ? [[]]
    : these.flatMap((one, at) => orders(these.toSpliced(at, 1)).map((rest) => [one, ...rest]))

/** The page hidden and frozen for `ms`; the relay lets a stream go that says nothing for 60 s. */
function leave(world: World, ms: number): void {
  world.see(false)
  world.sleep(ms)
  world.dead = ms >= 60_000
}

const AWAY = [2_000, 30_000, 65_000, 300_000, 3_600_000]

describe('coming back', () => {
  for (const ms of AWAY)
    test(`after ${String(ms / 1000)} s, the thaw telling in any order: live by itself, nothing over the chat`, () => {
      const thaw = {
        shown: (world: World) => world.see(true, ms),
        network: (world: World) => world.network(true),
        read: (world: World) => world.line(CREATED),
        closed: (world: World) => {
          if (world.dead) world.end('transient')
        },
      }
      for (const order of orders(Object.values(thaw))) {
        const world = new World()
        leave(world, ms)
        for (const moment of order) moment(world)
        const items = world.driver.view.open[SID]?.items.length
        world.pass(3_000)
        expect(world.live).toBe(true)
        expect(world.over).toEqual([])
        expect(world.spawns).toBeLessThanOrEqual(1)
        expect(world.driver.view.open[SID]?.items.length).toBe(items)
      }
    })

  test('to a stream that is dead and says nothing: the ticket is on its way beside the question', () => {
    const world = new World()
    leave(world, 65_000)
    world.see(true, 65_000)
    expect([world.asked, world.prepares]).toEqual([1, 1])
    // The ticket is there, so the relay answers and the machine does not: not waited for longer.
    world.pass(TICKET_MS)
    expect(world.spawns).toBe(1)
    world.pass(MAKE_MS + 2 * ANSWER_MS)
    expect(world.live).toBe(true)
  })

  test('asks for the chat as the connection opens, and once', () => {
    const world = new World()
    leave(world, 600_000)
    world.end('transient')
    const before = world.driver.count('session/resume')
    world.see(true, 600_000)
    world.pass(MAKE_MS - 1)
    expect(world.live).toBe(false)
    world.pass(1)
    expect(world.live).toBe(true)
    world.pass(ANSWER_MS)
    expect(world.driver.count('session/resume')).toBe(before + 1)
  })

  test('to a stream that lives: it stays, and one ticket is all it cost', () => {
    const world = new World()
    world.see(false)
    world.sleep(40_000)
    world.see(true, 40_000)
    world.pass(10_000)
    expect([world.spawns, world.prepares, world.asked]).toEqual([0, 1, 1])
  })

  test('with a token that ran out: the connection waits for the fresh one alone', () => {
    const world = new World()
    leave(world, 3_600_000)
    world.end('authentication')
    world.see(true, 3_600_000)
    world.pass(1_000)
    expect(world.spawns).toBe(0)
    world.token()
    world.pass(2_000)
    expect(world.live).toBe(true)
    expect(world.over).toEqual([])
  })

  test('a device that slept with the page in view: the timer that rings late finds it out', () => {
    const world = new World()
    world.pass(1_000)
    world.sleep(3_600_000)
    world.dead = true
    world.pass(4_000)
    expect(world.live).toBe(true)
    expect([world.asked, world.prepares, world.spawns]).toEqual([1, 1, 1])
  })
})

describe('a page in view', () => {
  test('that is idle asks whether the machine is there and nothing of the relay', () => {
    const world = new World()
    world.pass(600_000)
    expect([world.spawns, world.prepares]).toEqual([0, 0])
    expect(world.asked).toBeLessThanOrEqual(600_000 / SILENCE_MS)
    expect(world.live).toBe(true)
  })

  test('whose stream died with no close is live again, with no event of the browser', () => {
    const world = new World()
    world.dead = true
    world.pass(SILENCE_MS + 4_000)
    expect(world.live).toBe(true)
    expect(world.over).toEqual([])
  })

  test('of an agent at work finds a stream that died with no close much sooner', () => {
    const world = new World()
    const update = { sessionUpdate: 'state_update', state: 'running' }
    const params = { sessionId: SID, update }
    world.line(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params }))
    world.dead = true
    world.pass(WATCHED_SILENCE_MS + 4_000)
    expect(world.live).toBe(true)
    expect([world.asked, world.spawns]).toEqual([1, 1])
  })

  test('whose message went with nothing heard after it asks in seconds', () => {
    const world = new World()
    world.pass(1_000)
    world.dead = true
    world.take(world.driver.intent({ type: 'cancel', session: SID }))
    world.pass(8_000)
    expect(world.live).toBe(true)
    expect(world.spawns).toBe(1)
  })

  test('whose network changed asks at once, however lately the machine was heard', () => {
    const world = new World()
    world.pass(1_000)
    world.dead = true
    world.see(true, 5_000, true)
    world.pass(3_000)
    expect(world.live).toBe(true)
  })
})

describe('a hidden page', () => {
  test('whose stream ended asks for nothing until it is shown, whatever comes', () => {
    const world = new World()
    world.see(false)
    world.end('transient')
    world.network(false, false)
    world.network(true, false)
    world.pass(3_600_000)
    expect([world.spawns, world.prepares, world.asked]).toEqual([0, 0, 0])
    world.see(true, 3_600_000)
    expect(world.spawns).toBe(1)
    world.pass(1_000)
    expect(world.live).toBe(true)
    expect(world.over).toEqual([])
  })

  test('held for work tries less and less often, and lets go after ten minutes', () => {
    const world = new World()
    world.take(world.driver.event({ kind: 'holds', why: 'work', on: true }))
    world.see(false)
    world.refuse = () => 'offline'
    world.end('offline')
    world.pass(RELEASE_MS - 1)
    expect(world.spawns).toBeGreaterThan(3)
    expect(world.spawns).toBeLessThan(15)
    expect(world.driver.view.connection.lost ?? false).toBe(false)
    world.pass(1)
    expect(world.driver.view.connection.lost).toBe(true)
    const tried = world.spawns
    world.pass(3_600_000)
    expect(world.spawns).toBe(tried)
    world.refuse = () => null
    world.see(true, 3_600_000)
    world.pass(1_000)
    expect(world.live).toBe(true)
  })

  test('connects at once for the person’s answer on a notice, whatever the pause was', () => {
    const world = new World()
    world.see(false)
    world.end('transient')
    world.pass(120_000)
    expect(world.spawns).toBe(0)
    world.take(world.driver.event({ kind: 'holds', why: 'answer', on: true }))
    expect(world.spawns).toBe(1)
  })

  test('of a daemon on this computer connects again whatever is shown', () => {
    const driver = new Driver().ready()
    driver.event({ kind: 'presence', shown: false, online: false, away: 0, moved: false })
    const effects = driver.event({ kind: 'exited', code: 0, signal: null, stderr: '' })
    expect(effects.some((effect) => effect.kind === 'spawn')).toBe(true)
  })

  test('that serves tools to an agent at work keeps its connection for it', () => {
    const world = new World()
    const server = { type: 'acp', name: 'window', serverId: 'window' } as const
    world.take(world.driver.event({ kind: 'mcp', servers: [server] }))
    world.line(ANSWER_CHUNK)
    world.driver.line({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { sessionId: SID, update: { sessionUpdate: 'state_update', state: 'running' } },
    })
    world.see(false)
    world.end('transient')
    world.pass(3_000)
    expect(world.live).toBe(true)
  })
})

describe('a relay in trouble', () => {
  test('a stream that keeps breaking: six in a row with no word, then the person is told', () => {
    const world = new World()
    let broken = 0
    world.refuse = () => {
      broken += 1
      return 'broken'
    }
    world.end('broken')
    world.pass(60_000)
    expect(broken).toBe(5)
    expect(world.driver.view.connection).toMatchObject({
      phase: 'failed',
      problem: { actions: ['retry'] },
    })
    // Each return tries once more without a word.
    world.see(false)
    world.see(true, 60_000)
    expect(world.driver.view.connection.phase).toBe('starting')
    world.pass(60_000)
    expect(broken).toBe(6)
  })

  test('a stream that breaks every half a minute is mended, and soon no more at once', () => {
    const world = new World()
    const spawned: boolean[] = []
    for (let n = 0; n < 8; n += 1) {
      world.pass(31_000)
      const before = world.spawns
      world.end('broken')
      spawned.push(world.spawns > before)
      world.pass(20_000)
      expect(world.live).toBe(true)
    }
    expect(spawned).toEqual([true, true, true, true, true, false, false, false])
    expect(world.over).toEqual([])
  })

  test('that crashes ends every page in view at once: each comes back at a moment of its own', () => {
    const world = new World()
    world.pass(15_000)
    world.end('transient')
    expect(world.spawns).toBe(0)
    world.pass(500)
    expect(world.spawns).toBe(1)
  })

  test('that restarts is never met at once, even on a return', () => {
    const world = new World()
    world.see(false)
    world.sleep(20_000)
    world.see(true, 20_000)
    world.end('busy', 2)
    expect(world.spawns).toBe(0)
    world.see(true, 0)
    expect(world.spawns).toBe(0)
    world.pass(2_000)
    expect(world.spawns).toBe(1)
  })

  test('that refuses fresh tokens is asked less and less often', () => {
    const world = new World()
    world.refuse = () => 'authentication'
    world.end('authentication')
    for (let second = 0; second < 600; second += 1) {
      world.token()
      world.pass(1_000)
    }
    expect(world.spawns).toBeLessThan(60)
    expect(world.over).toEqual([])
  })

  test('a device that was removed stops at once, and no return tries it again', () => {
    const world = new World()
    world.end('trust')
    world.see(false)
    world.see(true, 3_600_000)
    world.token()
    world.network(true)
    world.pass(3_600_000)
    expect(world.spawns).toBe(0)
    expect(world.driver.view.connection.phase).toBe('failed')
  })
})
