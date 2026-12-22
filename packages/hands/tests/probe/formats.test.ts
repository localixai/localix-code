/**
 * What a person writes read into what the browser's own fields take: a time, a day and a time, a
 * month; what is not understood is left as it is, for the field to refuse.
 */
import { describe, expect, test } from 'bun:test'

import { isoDate, WHOLE } from '../../src/probe/formats.ts'

const read = (type: string, text: string) => WHOLE[type]?.read(text)

describe('a date', () => {
  test('in the ways people write one', () => {
    for (const said of ['2027-03-14', '2027/3/14', '14.03.2027', '03/14/2027', '14/03/2027'])
      expect(isoDate(said)).toBe('2027-03-14')
    for (const said of ['Mar 14, 2027', '14 March 2027', 'March 14th 2027'])
      expect(isoDate(said)).toBe('2027-03-14')
    expect(isoDate('next Tuesday')).toBe('next Tuesday')
  })
})

describe('a time', () => {
  test('by the half of the day or the whole of it', () => {
    expect(read('time', '2:30 pm')).toBe('14:30')
    expect(read('time', '9am')).toBe('09:00')
    expect(read('time', '12:05 am')).toBe('00:05')
    expect(read('time', '12 pm')).toBe('12:00')
    expect(read('time', '14.30')).toBe('14:30')
    expect(read('time', '14:30:15')).toBe('14:30:15')
    expect(read('time', 'half past two')).toBe('half past two')
    expect(read('time', '7')).toBe('7')
  })

  test('with its day', () => {
    expect(read('datetime-local', '2026-11-05T14:30')).toBe('2026-11-05T14:30')
    expect(read('datetime-local', '2026-11-05 14:30')).toBe('2026-11-05T14:30')
    expect(read('datetime-local', 'Nov 5, 2026 9:15 am')).toBe('2026-11-05T09:15')
    expect(read('datetime-local', 'Nov 5, 2026 at 9:15 am')).toBe('2026-11-05T09:15')
  })
})

test('a month by its name or its number', () => {
  for (const said of ['2027-03', 'March 2027', 'Mar 2027', '03/2027', '2027-3'])
    expect(read('month', said)).toBe('2027-03')
})
