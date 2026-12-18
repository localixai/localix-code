/**
 * The Git recount's guard: asks that come while a read runs fold into one more read, and a read
 * that fails is still followed by the next ask.
 */
import { expect, test } from 'bun:test'

import { OneAtATime } from '../src/context/one-at-a-time.ts'

test('a burst of asks while a read runs makes one more read, not one per ask', async () => {
  const finish: (() => void)[] = []
  const end = () => {
    const done = finish.shift()
    if (done === undefined) throw new Error('no read is running')
    done()
  }
  let started = 0
  const reads = new OneAtATime(() => {
    started += 1
    return new Promise<void>((done) => finish.push(done))
  })
  reads.ask()
  for (let i = 0; i < 20; i++) reads.ask()
  expect(started).toBe(1)
  end()
  await Bun.sleep(0)
  expect(started).toBe(2)
  end()
  await Bun.sleep(0)
  expect(started).toBe(2)
})

test('an ask after the read ended starts a read at once', async () => {
  let started = 0
  const reads = new OneAtATime(async () => {
    started += 1
  })
  reads.ask()
  await Bun.sleep(0)
  reads.ask()
  expect(started).toBe(2)
})

test('a read that failed, and said so, still lets the next ask run', async () => {
  const said: string[] = []
  let started = 0
  const reads = new OneAtATime(() => {
    started += 1
    return Promise.reject(new Error('git went away')).catch((error: Error) => {
      said.push(error.message)
    })
  })
  reads.ask()
  await Bun.sleep(0)
  reads.ask()
  expect(said).toEqual(['git went away'])
  expect(started).toBe(2)
})

test('stop cancels queued follow-up reads and ignores later asks', async () => {
  const finish: (() => void)[] = []
  let started = 0
  const reads = new OneAtATime(() => {
    started += 1
    return new Promise<void>((done) => {
      finish.push(done)
    })
  })
  reads.ask()
  reads.ask()
  reads.stop()
  finish.shift()?.()
  await Bun.sleep(0)
  reads.ask()
  expect(started).toBe(1)
})
