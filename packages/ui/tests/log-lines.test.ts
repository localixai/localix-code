/**
 * The daemon's log as its viewer reads it (TERM-137): a filter keeps the lines that hold its words
 * anywhere (time, level, event, fields), case aside; a log over midnight says where each day
 * starts, one of one day says nothing of days; Copy takes the lines shown, one a line.
 */
import { describe, expect, test } from 'bun:test'

import type { LogLineView } from '@localix-code/contracts'

import { copied, dayName, filtered, lineText, logRows } from '../src/home/log-lines.ts'

const line = (at: string | null, event: string, fields = {}, level: string | null = null) =>
  ({ at, event, fields, level }) as LogLineView

const lines = [
  line('2026-12-14T23:59:58Z', 'client.connected', { device: 'vscode' }),
  line('2026-12-15T00:00:03Z', 'link.lost', { retry_in: '5s' }, 'warn'),
  line(null, 'a line that was not an event'),
]

describe('the log viewer', () => {
  test('a filter keeps the lines holding its words anywhere, case aside', () => {
    expect(filtered(lines, 'VSCODE').map((each) => each.event)).toEqual(['client.connected'])
    expect(filtered(lines, 'warn').map((each) => each.event)).toEqual(['link.lost'])
    expect(filtered(lines, '00:00:03').map((each) => each.event)).toEqual(['link.lost'])
    expect(filtered(lines, '  ')).toBe(lines)
    expect(filtered(lines, 'nothing like it')).toEqual([])
  })

  test('says where each day starts, only when the lines span days', () => {
    expect(logRows(lines).map((row) => ('day' in row ? row.day : row.line.event))).toEqual([
      '2026-12-14',
      'client.connected',
      '2026-12-15',
      'link.lost',
      'a line that was not an event',
    ])
    expect(logRows(lines.slice(1)).every((row) => 'line' in row)).toBe(true)
    expect(dayName('2026-12-15')).toBe('Dec 15')
  })

  test('copies the lines shown as they read', () => {
    expect(lineText(lines[1] as LogLineView)).toBe('00:00:03 warn link.lost retry_in=5s')
    expect(copied(lines.slice(1))).toBe(
      '00:00:03 warn link.lost retry_in=5s\na line that was not an event',
    )
  })
})
