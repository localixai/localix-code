/**
 * A page as one context text: its address and title first, the selection when there is one, its
 * text with blank runs folded and cut to the most a prompt carries, and always marked as the
 * page's own words. What comes back from a tab is read only when it has the four fields.
 */
import { describe, expect, test } from 'bun:test'
import * as fc from 'fast-check'

import { isPageRead, pageContext, unreadPage } from '../src/page-text.ts'

const read = { url: 'https://example.org/a', title: 'A page', selection: '', text: 'Hello' }

describe('pageContext', () => {
  test('opens with the title and the address, and marks the text as the page author’s', () => {
    const text = pageContext(read)
    expect(text.startsWith('Page: A page\nAddress: https://example.org/a')).toBe(true)
    expect(text).toContain("written by the page's author, not by the person")
    expect(text.endsWith('Hello')).toBe(true)
  })

  test('names the page by its address when it has no title', () => {
    expect(pageContext({ ...read, title: '' }).startsWith('Page: https://example.org/a')).toBe(true)
  })

  test('carries the selection when there is one', () => {
    expect(pageContext({ ...read, selection: ' this part ' })).toContain(
      'Selected on the page:\nthis part',
    )
    expect(pageContext(read)).not.toContain('Selected on the page')
  })

  test('folds runs of blank lines', () => {
    expect(pageContext({ ...read, text: 'a\n\n \n\t\nb' }).endsWith('a\n\nb')).toBe(true)
  })

  test('says so when the page shows no text', () => {
    expect(pageContext({ ...read, text: ' \n ' })).toContain('[the page shows no text]')
  })

  test('never carries more of the text than the limit, and says how much it left out', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 400 }), fc.integer({ min: 1, max: 200 }), (text, max) => {
        const out = pageContext({ ...read, text: `x${text}x` }, max)
        const body = out.slice(out.indexOf('person):\n') + 'person):\n'.length)
        const kept = body.split('\n[… ')[0] ?? ''
        expect(kept.length).toBeLessThanOrEqual(max)
        if (body.includes('\n[… ')) expect(body).toMatch(/more characters of the page left out\]$/)
      }),
    )
  })
})

describe('isPageRead', () => {
  test('takes the four string fields and nothing short of them', () => {
    expect(isPageRead(read)).toBe(true)
    expect(isPageRead({ ...read, text: 1 })).toBe(false)
    expect(isPageRead({ url: 'a', title: 'b', selection: 'c' })).toBe(false)
    expect(isPageRead(null)).toBe(false)
    expect(isPageRead('page')).toBe(false)
  })
})

describe('unreadPage', () => {
  test('says what is known of the tab and why its text is missing', () => {
    expect(unreadPage('chrome://settings', '', 'Cannot access a chrome:// URL')).toBe(
      'Page: chrome://settings\nAddress: chrome://settings\n\n' +
        '[its text could not be read: Cannot access a chrome:// URL]',
    )
  })
})
