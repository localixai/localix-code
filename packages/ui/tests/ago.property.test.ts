/**
 * The moment the words of an age change (`nextAgo`) is the moment `ago` says other words: the same
 * until just before it, others at it, for any age, one ahead of this clock too.
 */
import { expect, test } from 'bun:test'
import { assert, constantFrom, integer, oneof, property } from 'fast-check'

import { ago } from '../src/home/app-updates.ts'
import { nextAgo } from '../src/motion/ago.tsx'

const DAY = 86_400_000

test('the words stand until the next moment and change at it', () => {
  const past = oneof(
    integer({ min: -DAY, max: 3 * DAY }),
    integer({ min: 0, max: 400 * DAY }),
    constantFrom(0, 59_999, 60_000, 3_599_999, 3_600_000, 2 * DAY - 1, 2 * DAY),
  )
  assert(
    property(past, (ms) => {
      const now = 1_800_000_000_000
      const at = now - ms
      const next = nextAgo(at, now)
      expect(next).toBeGreaterThan(now)
      expect(ago(at, next - 1)).toBe(ago(at, now))
      expect(ago(at, next)).not.toBe(ago(at, now))
    }),
  )
})
