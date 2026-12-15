/**
 * The daemon's log as its viewer reads it (TERM-137): a filter keeps the lines that hold its words
 * anywhere (time, level, event, fields), case aside; a log over midnight says where each day
 * starts, one of one day says nothing of days; Copy takes the lines shown, one a line. The daemon
 * writes its times in UTC; the viewer reads each in the person's own time zone (here fixed).
 */
import { describe, expect, test } from 'bun:test'

import type { LogLineView } from '@localix-code/contracts'

import { clockOf, copied, dayName, filtered, lineText, logRows } from '../src/home/log-lines.ts'

const line = (at: string | null, event: string, fields = {}, level: string | null = null) =>
  ({ at, event, fields, level }) as LogLineView

const UTC = 'UTC'

const lines = [
  line('2026-12-14T23:59:58Z', 'client.connected', { device: 'vscode' }),
  line('2026-12-15T00:00:03Z', 'link.lost', { retry_in: '5s' }, 'warn'),
  line(null, 'a line that was not an event'),
]

describe('the log viewer', () => {
  test('a filter keeps the lines holding its words anywhere, case aside', () => {
    expect(filtered(lines, 'VSCODE', UTC).map((each) => each.event)).toEqual(['client.connected'])
    expect(filtered(lines, 'warn', UTC).map((each) => each.event)).toEqual(['link.lost'])
    expect(filtered(lines, '00:00:03', UTC).map((each) => each.event)).toEqual(['link.lost'])
    expect(filtered(lines, '  ', UTC)).toBe(lines)
    expect(filtered(lines, 'nothing like it', UTC)).toEqual([])
  })

  test('says where each day starts, only when the lines span days', () => {
    expect(logRows(lines, UTC).map((row) => ('day' in row ? row.day : row.line.event))).toEqual([
      '2026-12-14',
      'client.connected',
      '2026-12-15',
      'link.lost',
      'a line that was not an event',
    ])
    expect(logRows(lines.slice(1), UTC).every((row) => 'line' in row)).toBe(true)
    expect(dayName('2026-12-15')).toBe('Dec 15')
  })

  test('copies the lines shown as they read', () => {
    expect(lineText(lines[1] as LogLineView, UTC)).toBe('00:00:03 warn link.lost retry_in=5s')
    expect(copied(lines.slice(1), UTC)).toBe(
      '00:00:03 warn link.lost retry_in=5s\na line that was not an event',
    )
  })

  test('reads each time in the person’s zone, and turns the day at their midnight', () => {
    expect(clockOf('2026-12-14T23:59:58Z', 'Asia/Nicosia')).toBe('01:59:58')
    expect(clockOf('2026-12-15T10:42:07+02:00', UTC)).toBe('08:42:07')
    expect(clockOf('not a time', UTC)).toBe('')
    expect(clockOf(null, UTC)).toBe('')
    // At UTC+2 both lines are of the 15th: no day's head between them.
    expect(logRows(lines, 'Asia/Nicosia').every((row) => 'line' in row)).toBe(true)
    // At UTC-5 they are of the 14th, after the midnight of an earlier line of the 13th.
    const late = [line('2026-12-14T04:00:00Z', 'daemon.started'), ...lines]
    expect(
      logRows(late, 'America/New_York').flatMap((row) => ('day' in row ? [row.day] : [])),
    ).toEqual(['2026-12-13', '2026-12-14'])
    expect(filtered(lines, '01:59', 'Asia/Nicosia').map((each) => each.event)).toEqual([
      'client.connected',
    ])
  })
})
