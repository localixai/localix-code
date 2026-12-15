/**
 * A comment on a page's element as the composer gets it (TERM-136): the page as a chip, then the
 * element and the note as words. What the element is comes from a stranger's page: it is cut to
 * its bound and cannot leave its quote; the note is cut to its own.
 */
import { describe, expect, test } from 'bun:test'

import { ELEMENT_MOST, NOTE_MOST, commentParts } from '../src/web/page-comment.tsx'

const picked = { element: 'button "Save Changes"', url: 'http://localhost:5173/', title: 'Acme' }

describe('a comment for the agent', () => {
  test('is the page as a chip, then the element quoted and the note', () => {
    expect(commentParts(picked, '  make it primary ')).toEqual([
      { kind: 'ref', ref: { kind: 'page', tab: null, url: picked.url, label: 'Acme' } },
      { kind: 'text', text: ' On the element `button "Save Changes"`: make it primary' },
    ])
  })

  test('names the page by its address when it has no title', () => {
    const [chip] = commentParts({ ...picked, title: ' ' }, 'x')
    expect(chip).toEqual({
      kind: 'ref',
      ref: { kind: 'page', tab: null, url: picked.url, label: picked.url },
    })
  })

  test("keeps the page's words in their quote and both within their bounds", () => {
    const element = `a\`b\n${'x'.repeat(ELEMENT_MOST * 2)}`
    const [, words] = commentParts({ ...picked, element }, 'y'.repeat(NOTE_MOST * 2))
    const text = words?.kind === 'text' ? words.text : ''
    const quoted = text.slice(text.indexOf('`') + 1, text.indexOf('`:'))
    expect(quoted.includes('`')).toBe(false)
    expect(quoted.includes('\n')).toBe(false)
    expect(quoted.length).toBeLessThanOrEqual(ELEMENT_MOST)
    expect(text.length).toBeLessThanOrEqual(ELEMENT_MOST + NOTE_MOST + 40)
  })
})
