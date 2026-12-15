/**
 * The one toast: a new line replaces the one shown, a close of an older one leaves the newer
 * standing, and its time runs out on one armed timer for its moment, stopped while it is held and
 * armed again for what was left; a serious failure has no time and waits to be closed.
 */
import { expect, test } from 'bun:test'

import { leaveClock, LEAVE_MS } from '../src/toast/leave.ts'
import { dismissToast, showToast, toastNow, onToast } from '../src/toast/store.ts'

test('a new toast replaces the one shown; closing an older one leaves it', () => {
  const told: string[] = []
  const stop = onToast(() => told.push(toastNow()?.text ?? 'none'))
  showToast('Copied')
  const first = toastNow()
  showToast('Push failed: rejected', 'error')
  expect(toastNow()?.look).toBe('error')
  if (first) dismissToast(first.id)
  expect(toastNow()?.text).toBe('Push failed: rejected')
  dismissToast(toastNow()?.id ?? -1)
  expect(toastNow()).toBeNull()
  expect(told).toEqual(['Copied', 'Push failed: rejected', 'none'])
  stop()
})

/** A clock whose one timer the test fires. */
function fakeTime() {
  const time = { now: 0, due: null as { at: number; run: () => void } | null, armed: 0 }
  const clock = {
    now: () => time.now,
    arm: (ms: number, run: () => void) => {
      time.armed += 1
      const due = { at: time.now + ms, run }
      time.due = due
      return () => {
        if (time.due === due) time.due = null
      }
    },
  }
  const pass = (ms: number) => {
    time.now += ms
    const due = time.due
    if (due && due.at <= time.now) {
      time.due = null
      due.run()
    }
  }
  return { time, clock, pass }
}

test('a toast leaves at its moment on one timer, held time not counted', () => {
  const { time, clock, pass } = fakeTime()
  const left: number[] = []
  const leave = leaveClock(clock)
  leave.set(1, LEAVE_MS.done, false, () => left.push(1))
  expect(time.armed).toBe(1)
  pass(1_000)
  leave.set(1, LEAVE_MS.done, true, () => left.push(1))
  pass(10_000)
  expect(left).toEqual([])
  leave.set(1, LEAVE_MS.done, false, () => left.push(1))
  pass(LEAVE_MS.done - 1_001)
  expect(left).toEqual([])
  pass(1)
  expect(left).toEqual([1])
  expect(time.armed).toBe(2)
})

test('a serious failure has no time: it stays until closed', () => {
  const { time, clock } = fakeTime()
  leaveClock(clock).set(2, undefined, false, () => undefined)
  expect(time.armed).toBe(0)
  expect(time.due).toBeNull()
})

test('a new toast starts its whole time again', () => {
  const { clock, pass } = fakeTime()
  const left: number[] = []
  const leave = leaveClock(clock)
  leave.set(1, 1_000, false, () => left.push(1))
  pass(900)
  leave.set(2, 1_000, false, () => left.push(2))
  pass(900)
  expect(left).toEqual([])
  pass(100)
  expect(left).toEqual([2])
})
