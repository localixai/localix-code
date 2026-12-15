/**
 * Which taps leave an app around the page: a web or mail link is asked about before it opens outside;
 * anything else a chat draws as a link (a path, an anchor, a script) is not one.
 */
import { describe, expect, test } from 'bun:test'

import { outsideLink } from '../src/lib/outside-link.ts'

describe('outsideLink', () => {
  test('a web or mail address is one, kept whole', () => {
    expect(outsideLink('https://example.com/a?b=1#c')).toBe('https://example.com/a?b=1#c')
    expect(outsideLink('http://127.0.0.1:8000/')).toBe('http://127.0.0.1:8000/')
    expect(outsideLink('mailto:someone@example.com')).toBe('mailto:someone@example.com')
  })

  test('a path, an anchor, a script or nothing is not', () => {
    expect(outsideLink('src/main.ts')).toBeNull()
    expect(outsideLink('#heading')).toBeNull()
    expect(outsideLink('javascript:alert(1)')).toBeNull()
    expect(outsideLink('file:///etc/passwd')).toBeNull()
    expect(outsideLink('')).toBeNull()
    expect(outsideLink(null)).toBeNull()
  })
})
