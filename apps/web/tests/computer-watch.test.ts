/**
 * The account's computers watched (TERM-150, found on Android and the Mac: a computer whose remote
 * access was turned on again was not noticed until a reload). While the window is shown the list
 * holds one request the relay answers when the list changes (`?wait=<revision>`), and asks again
 * as each is answered; a `304` asks again with the same revision; a refusal, `429`, `5xx` or a
 * network failure stops the watch until the page's next event (shown again, the network back, a
 * connection's end: `refresh`), unless a connection waits on a computer that is away: then it is
 * asked again, each time later (found on Android on 2026-12-23: the relay restarted with the app in
 * front, and the window never came back). Hidden or signed out, the held request is
 * cancelled. Only the newest ask's answer is taken, so a late one never puts an older list back.
 * The relay here is a fake that holds each request until the test answers it.
 */
import { expect, test } from 'bun:test'
import type { Computer } from '@localix-code/contracts'

import type { Watched } from '../src/host/account-port.ts'
import { computerList } from '../src/host/computer-list.ts'
import { accountList } from '../src/host/machine-list.ts'

const computer = (device: string, more: Partial<Computer> = {}): Computer => ({
  device: device.repeat(32),
  name: 'Studio',
  hostname: 'studio.local',
  platform: 'macos',
  version: '0.11.0',
  admission: 'account',
  remote: true,
  online: true,
  seen: 1_700_000_000,
  noise: 'k'.repeat(43),
  since: 1_700_000_000,
  ...more,
})
const OFF = computer('a', { online: false, remote: false, noise: null, since: null })
const ON = computer('a')

/** One request the fake relay holds: what it was asked with, and how the test answers it. */
interface Held {
  readonly wait: string | null
  readonly signal: AbortSignal
  readonly answer: (watched: Watched) => Promise<void>
  readonly fail: (why: unknown) => Promise<void>
}

/** Answers an ask by `run`, then lets the list take it and ask again, on the turns after it. */
async function settle(run: () => void): Promise<void> {
  run()
  for (let turn = 0; turn < 5; turn += 1) await Promise.resolve()
}

/** A relay that holds every request until the test answers it. */
function fakeRelay() {
  const asked: Held[] = []
  const answered = new Set<Held>()
  const ask = (wait: string | null, signal: AbortSignal) =>
    new Promise<Watched>((resolve, reject) => {
      const held: Held = {
        wait,
        signal,
        answer: (watched) => settle(() => (answered.add(held), resolve(watched))),
        fail: (why) => settle(() => (answered.add(held), reject(why))),
      }
      // A request cancelled ends there, as the browser's own does.
      signal.addEventListener('abort', () => reject(new Error('cancelled')))
      asked.push(held)
    })
  /** The requests still held open: asked, neither answered nor cancelled. */
  const open = () => asked.filter((held) => !answered.has(held) && !held.signal.aborted)
  const last = (): Held => {
    const held = asked.at(-1)
    if (held === undefined) throw new Error('nothing asked')
    return held
  }
  return { asked, ask, last, open }
}

const listed = (rows: readonly Computer[], revision: string | null): Watched => ({
  computers: rows,
  revision,
})

function listOf(
  relay: ReturnType<typeof fakeRelay>,
  shown = () => true,
  later?: (missed: number, ask: () => void) => () => void,
) {
  return computerList({
    ...(later ? { later } : {}),
    first: [OFF],
    ask: relay.ask,
    shown,
    entries: (rows) =>
      accountList(rows, null, 'This Computer', () => ({ joining: null, tooOld: false })),
  })
}

test('a computer turned on again while the window is shown is noticed, and reached, with no reload', async () => {
  const relay = fakeRelay()
  const list = listOf(relay)
  let reached: Computer | null = null
  void list.online(OFF.device).then((row) => (reached = row))
  const read = list.refresh()
  expect(relay.last().wait).toBeNull()
  await relay.last().answer(listed([OFF], 'r1'))
  await read
  // The list is held at its revision; turned on there, the relay answers it.
  expect(relay.last().wait).toBe('r1')
  expect(list.now()[0]?.state).toEqual({ kind: 'remote_off' })
  await relay.last().answer(listed([ON], 'r2'))
  expect(list.now()[0]?.state).toEqual({ kind: 'ready' })
  expect(reached).toMatchObject({ device: ON.device, online: true })
  // And it is held again, at the new revision.
  expect(relay.asked.map((held) => held.wait)).toEqual([null, 'r1', 'r2'])
})

test('a list that did not change by the relay’s bound is asked again at the same revision', async () => {
  const relay = fakeRelay()
  const list = listOf(relay)
  void list.refresh()
  await relay.last().answer(listed([OFF], 'r1'))
  await relay.last().answer({ computers: null, revision: 'r1' })
  expect(relay.asked.map((held) => held.wait)).toEqual([null, 'r1', 'r1'])
})

for (const why of ['429', '503', 'the network'])
  test(`a watch refused (${why}) stops until the page's next event, which reads the list again`, async () => {
    const relay = fakeRelay()
    const list = listOf(relay)
    void list.refresh()
    await relay.last().answer(listed([OFF], 'r1'))
    await relay.last().fail(new Error(why))
    expect(relay.asked).toHaveLength(2)
    // The page's own event (shown again, the network back, a connection's end).
    void list.refresh()
    expect(relay.asked.map((held) => held.wait)).toEqual([null, 'r1', null])
  })

test('hidden, the held request is cancelled and nothing more is asked; shown again, one read', async () => {
  const relay = fakeRelay()
  let shown = true
  const list = listOf(relay, () => shown)
  void list.refresh()
  await relay.last().answer(listed([OFF], 'r1'))
  const held = relay.last()
  shown = false
  list.stop()
  expect(held.signal.aborted).toBe(true)
  await held.answer(listed([ON], 'r2'))
  expect(list.now()[0]?.state).toEqual({ kind: 'remote_off' })
  expect(relay.asked).toHaveLength(2)
  // A read while hidden (a connection's end) holds nothing after it.
  void list.refresh()
  await relay.last().answer(listed([OFF], 'r1'))
  expect(relay.asked).toHaveLength(3)
  shown = true
  void list.refresh()
  await relay.last().answer(listed([ON], 'r2'))
  expect(relay.asked.map((each) => each.wait)).toEqual([null, 'r1', null, null, 'r2'])
})

test('a late answer of an older ask never puts an older list over a newer one', async () => {
  const relay = fakeRelay()
  let shown = true
  const list = listOf(relay, () => shown)
  void list.refresh()
  await relay.last().answer(listed([OFF], 'r1'))
  const old = relay.last()
  // Hidden and shown again: the held request is cancelled, and the list read anew.
  shown = false
  list.stop()
  shown = true
  void list.refresh()
  expect(old.signal.aborted).toBe(true)
  await relay.last().answer(listed([ON], 'r2'))
  await old.answer(listed([OFF], 'r0'))
  expect(list.now()[0]?.state).toEqual({ kind: 'ready' })
})

test('one request is held per list, whatever events come while it is held', async () => {
  const relay = fakeRelay()
  let shown = true
  const list = listOf(relay, () => shown)
  void list.refresh()
  await relay.last().answer(listed([ON], 'r1'))
  expect(relay.open()).toHaveLength(1)
  // The page focused again, a connection ends: the request already held answers for both.
  void list.refresh()
  const ended = list.refresh()
  expect(relay.asked).toHaveLength(2)
  expect(relay.open()).toHaveLength(1)
  // The list changes: the held request answers, the event's read with it, and one more is held.
  await relay.last().answer(listed([OFF], 'r2'))
  await ended
  expect(list.now()[0]?.state).toEqual({ kind: 'remote_off' })
  expect(relay.open().map((held) => held.wait)).toEqual(['r2'])
  // Hidden, or signed out: none.
  shown = false
  list.stop()
  expect(relay.open()).toHaveLength(0)
  void list.refresh()
  await relay.last().answer(listed([OFF], 'r2'))
  expect(relay.open()).toHaveLength(0)
})

test('two events at once read the list once', () => {
  const relay = fakeRelay()
  const list = listOf(relay)
  void list.refresh()
  void list.refresh()
  expect(relay.asked).toHaveLength(1)
})

test('a relay that names no revision is read, and nothing is held', async () => {
  const relay = fakeRelay()
  const list = listOf(relay)
  void list.refresh()
  await relay.last().answer(listed([ON], null))
  expect(list.now()[0]?.state).toEqual({ kind: 'ready' })
  expect(relay.asked).toHaveLength(1)
})

test('the session gone stops the watch', async () => {
  const relay = fakeRelay()
  const list = listOf(relay)
  void list.refresh()
  await relay.last().answer(listed([OFF], 'r1'))
  await relay.last().answer('ended')
  expect(relay.asked).toHaveLength(2)
  expect(list.now()).toHaveLength(1)
})

test('the relay restarting under an open window: the list is asked again until it answers', async () => {
  const relay = fakeRelay()
  const waits: { readonly missed: number; readonly ask: () => void }[] = []
  let off = 0
  const list = listOf(
    relay,
    () => true,
    (missed, ask) => {
      waits.push({ missed, ask })
      return () => void (off += 1)
    },
  )
  void list.refresh()
  await relay.last().answer(listed([ON], '1'))
  // It says every computer is off as it stops, then the next asks fail.
  await relay.last().answer(listed([OFF], '2'))
  let reached: Computer | null = null
  void list.online(OFF.device).then((row) => (reached = row))
  await relay.last().fail(new Error('502'))
  expect(waits.map((each) => each.missed)).toEqual([0])
  waits[0]?.ask()
  await relay.last().fail(new Error('502'))
  expect(waits.map((each) => each.missed)).toEqual([0, 1])
  waits[1]?.ask()
  await relay.last().answer(listed([ON], '1'))
  expect(reached as Computer | null).toEqual(ON)
  // Answered, the next miss is a first one; signed out, nothing is asked again.
  expect(relay.open()).toHaveLength(1)
  list.stop()
  expect(waits).toHaveLength(2)
  expect(off).toBeGreaterThan(0)
})

test('with no connection waiting, a failed ask is left for the page’s next event', async () => {
  const relay = fakeRelay()
  let later = 0
  const list = listOf(
    relay,
    () => true,
    () => {
      later += 1
      return () => undefined
    },
  )
  void list.refresh()
  await relay.last().answer(listed([ON], '1'))
  await relay.last().fail(new Error('502'))
  expect([later, relay.open().length]).toEqual([0, 0])
})

test('a connection that starts to wait after the list stopped has it read', async () => {
  const relay = fakeRelay()
  const list = listOf(relay)
  void list.refresh()
  await relay.last().answer(listed([ON], '1'))
  await relay.last().answer(listed([OFF], '2'))
  // The relay is gone before the window's own connection was told so.
  await relay.last().fail(new Error('502'))
  expect(relay.open()).toHaveLength(0)
  let reached: Computer | null = null
  void list.online(OFF.device).then((row) => (reached = row))
  expect(relay.last().wait).toBeNull()
  await relay.last().answer(listed([ON], '1'))
  expect(reached as Computer | null).toEqual(ON)
})
