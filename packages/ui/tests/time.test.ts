/**
 * Day groups, time labels and durations, at fixed local moments.
 */
import { expect, test } from 'bun:test'

import { dayGroup, duration, groupByDay, timeLabel, toolTime } from '../src/lib/time.ts'

const at = (day: number, hour = 12, minute = 0) => new Date(2026, 10, day, hour, minute).getTime()
const NOW = at(29, 15, 30)

test('day groups follow local midnights, not 24-hour spans', () => {
  expect(dayGroup(at(29, 0, 5), NOW)).toBe('today')
  expect(dayGroup(at(28, 23, 59), NOW)).toBe('yesterday')
  expect(dayGroup(at(28, 0, 1), NOW)).toBe('yesterday')
  expect(dayGroup(at(27, 23, 0), NOW)).toBe('week')
  expect(dayGroup(at(22, 12, 0), NOW)).toBe('week')
  expect(dayGroup(at(21, 23, 0), NOW)).toBe('earlier')
})

test('rows group by day in order, each group once, empty groups left out', () => {
  const rows = [at(29, 14), at(27), at(29, 9), at(20)]
  const groups = groupByDay(rows, (row) => row, NOW)
  expect(groups.map((group) => group.label)).toEqual(['Today', 'Previous 7 Days', 'Earlier'])
  expect(groups[0]?.rows).toEqual([at(29, 14), at(29, 9)])
  expect(groups[1]?.rows).toEqual([at(27)])
  expect(groups[2]?.rows).toEqual([at(20)])
})

test('time labels shorten by distance', () => {
  expect(timeLabel(at(29, 9, 5), NOW)).toBe('09:05')
  expect(timeLabel(at(28), NOW)).toBe('Yesterday')
  expect(timeLabel(at(25), NOW)).toBe('Wed')
  expect(timeLabel(at(3), NOW)).toBe('Nov 3')
  expect(timeLabel(new Date(2025, 0, 2).getTime(), NOW)).toBe('Jan 2, 2025')
})

test('durations', () => {
  expect(duration(0)).toBe('0s')
  expect(duration(12_400)).toBe('12s')
  expect(duration(65_000)).toBe('1m 05s')
  expect(duration(2 * 3_600_000 + 3 * 60_000)).toBe('2h 03m')
  expect(duration(-5)).toBe('0s')
})

test('tool times show only once they matter', () => {
  expect(toolTime(800)).toBeNull()
  expect(toolTime(1400)).toBe('1.4s')
  expect(toolTime(42_000)).toBe('42s')
})
