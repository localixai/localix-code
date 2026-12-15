/**
 * The device machine (`core/device.ts`): a page loads, checks its log and stands as what the
 * check says; a person enrols it and only the checked log makes it a member; a removal and a
 * conflict end its streams and stay; a change of account starts over, and a late result of the
 * old account changes nothing.
 */
import { expect, test } from 'bun:test'

import { START, stepDevice } from '../src/core/device.ts'
import type { Device, DeviceEvent } from '../src/core/device.ts'

function run(
  events: readonly DeviceEvent[],
  from: Device = START,
): { device: Device; effects: string[] } {
  let device = from
  const effects: string[] = []
  for (const event of events) {
    const next = stepDevice(device, event)
    device = next.device
    effects.push(...next.effects.map((effect) => `${effect.kind}:${effect.generation}`))
  }
  return { device, effects }
}

const signedIn: DeviceEvent[] = [
  { kind: 'account', generation: 1 },
  { kind: 'loaded', generation: 1 },
]

test('a page checks its log and stands as the check says; enrolling ends in a check', () => {
  const fresh = run([
    ...signedIn,
    { kind: 'checked', generation: 1, checked: { as: 'not_member', wasMember: false } },
  ])
  expect(fresh.device.stage).toBe('unenrolled')
  expect(fresh.effects).toEqual(['stop_streams:0', 'load:1', 'check:1'])
  const joined = run(
    [
      { kind: 'enrol', generation: 1 },
      { kind: 'enrolled', generation: 1, ended: 'joined' },
      { kind: 'checked', generation: 1, checked: { as: 'member' } },
    ],
    fresh.device,
  )
  expect(joined.effects).toEqual(['enroll:1', 'check:1'])
  expect(joined.device.stage).toBe('member')
  const mismatch = run(
    [
      { kind: 'enrol', generation: 1 },
      { kind: 'enrolled', generation: 1, ended: 'mismatch' },
    ],
    fresh.device,
  )
  expect(mismatch.device).toMatchObject({ stage: 'verifying', why: 'mismatch' })
})

test('removed from the log and a conflict: streams end, and it stays until the person acts', () => {
  const member = run([
    ...signedIn,
    { kind: 'checked', generation: 1, checked: { as: 'member' } },
  ]).device
  const removed = stepDevice(
    { ...member, stage: 'verifying' },
    {
      kind: 'checked',
      generation: 1,
      checked: { as: 'not_member', wasMember: true },
    },
  )
  expect(removed.device.stage).toBe('removed')
  expect(removed.effects).toEqual([{ kind: 'stop_streams', generation: 1 }])
  const conflict = stepDevice(
    { ...member, stage: 'verifying' },
    {
      kind: 'checked',
      generation: 1,
      checked: { as: 'conflict', reason: 'shorter' },
    },
  )
  expect(conflict.device).toMatchObject({ stage: 'conflict', why: 'shorter' })
  expect(stepDevice(conflict.device, { kind: 'enrol', generation: 1 }).device.stage).toBe(
    'conflict',
  )
  expect(stepDevice(conflict.device, { kind: 'recheck', generation: 1 }).effects).toEqual([
    { kind: 'check', generation: 1 },
  ])
})

test('a change of account starts over; a late result of the old account changes nothing', () => {
  const enrolling = run([
    ...signedIn,
    { kind: 'checked', generation: 1, checked: { as: 'not_member', wasMember: false } },
    { kind: 'enrol', generation: 1 },
  ]).device
  const switched = stepDevice(enrolling, { kind: 'account', generation: 2 })
  expect(switched.device).toEqual({ stage: 'loading', generation: 2, why: null })
  expect(switched.effects).toEqual([
    { kind: 'stop_streams', generation: 1 },
    { kind: 'load', generation: 2 },
  ])
  const late = stepDevice(switched.device, { kind: 'enrolled', generation: 1, ended: 'joined' })
  expect(late.device).toBe(switched.device)
  expect(late.effects).toEqual([])
  expect(stepDevice(switched.device, { kind: 'account', generation: 1 }).device).toBe(
    switched.device,
  )
})

test('a failed store stops the streams and waits for a person; an unreachable relay says why', () => {
  const verifying = run(signedIn).device
  const broken = stepDevice(verifying, {
    kind: 'checked',
    generation: 1,
    checked: { as: 'storage' },
  })
  expect(broken.device.stage).toBe('storage_error')
  expect(broken.effects).toEqual([{ kind: 'stop_streams', generation: 1 }])
  expect(stepDevice(broken.device, { kind: 'recheck', generation: 1 }).device.stage).toBe(
    'verifying',
  )
  const away = stepDevice(verifying, {
    kind: 'checked',
    generation: 1,
    checked: { as: 'unreachable', kind: 'authentication' },
  })
  expect(away.device).toMatchObject({ stage: 'offline', why: 'authentication' })
})
