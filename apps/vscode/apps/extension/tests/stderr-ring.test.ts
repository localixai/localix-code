/**
 * The daemon's stderr ring: lines framed however the chunks are cut, CRLF trimmed, only the last
 * lines kept, each cut to its width, and the unfinished line in the tail.
 */
import { describe, expect, test } from 'bun:test'

import { StderrRing } from '../src/daemon/stderr-ring.ts'

describe('StderrRing', () => {
  test('returns the lines a chunk completes, keeps the partial one for the tail', () => {
    const ring = new StderrRing()
    expect(ring.push('one\ntw')).toEqual(['one'])
    expect(ring.text()).toBe('one\ntw')
    expect(ring.push('o\r\nthree\n')).toEqual(['two', 'three'])
    expect(ring.text()).toBe('one\ntwo\nthree')
  })

  test('keeps only the last lines', () => {
    const ring = new StderrRing({ lines: 3, width: 100 })
    ring.push('1\n2\n3\n4\n5\n')
    expect(ring.text()).toBe('3\n4\n5')
  })

  test('cuts a long line, the partial one too', () => {
    const ring = new StderrRing({ lines: 5, width: 4 })
    expect(ring.push('abcdefgh\n')).toEqual(['abcd…'])
    ring.push('x'.repeat(1000))
    expect(ring.text()).toBe('abcd…\nxxxx…')
  })

  test('clear forgets everything', () => {
    const ring = new StderrRing()
    ring.push('a\nb')
    ring.clear()
    expect(ring.text()).toBe('')
  })

  test('wherever the text is cut, the same lines come out', () => {
    const text = 'alpha\nbeta\r\n\ngamma delta\n'
    for (let at = 0; at <= text.length; at += 1) {
      const ring = new StderrRing()
      const out = [...ring.push(text.slice(0, at)), ...ring.push(text.slice(at))]
      expect(out).toEqual(['alpha', 'beta', '', 'gamma delta'])
    }
  })
})
