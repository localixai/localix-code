/**
 * Where a page chip leads: its own tab while it still shows the page, another tab that does,
 * or a new tab at a web address; never a page that is not on the web.
 */
import { describe, expect, test } from 'bun:test'

import { pageTarget } from '../src/panel/page-target.ts'

const URL_A = 'https://example.com/notes#top'
const page = { tab: 7, url: URL_A }

describe('where a page chip leads', () => {
  test('its own tab, while that tab still shows the page', () => {
    const tabs = [{ id: 7, url: 'https://example.com/notes#later' }]
    expect(pageTarget(page, tabs)).toEqual({ kind: 'focus', tab: 7 })
  })

  test('another tab showing the page, once its own went elsewhere or closed', () => {
    const tabs = [
      { id: 7, url: 'https://other.example/' },
      { id: 9, url: 'https://example.com/notes' },
    ]
    expect(pageTarget(page, tabs)).toEqual({ kind: 'focus', tab: 9 })
    expect(pageTarget(page, [{ id: 9, url: URL_A }])).toEqual({ kind: 'focus', tab: 9 })
  })

  test('a new tab at its address when no tab shows it', () => {
    expect(pageTarget(page, [{ id: 3, url: 'https://other.example/' }])).toEqual({
      kind: 'open',
      url: URL_A,
    })
    expect(pageTarget({ tab: 7, url: 'http://127.0.0.1:8000/x' }, [])).toEqual({
      kind: 'open',
      url: 'http://127.0.0.1:8000/x',
    })
  })

  test('an address that is not a web page is never opened, only its own tab focused', () => {
    for (const url of [
      'chrome://settings/',
      'javascript:alert(1)',
      'file:///etc/hosts',
      'nonsense',
    ]) {
      expect(pageTarget({ tab: 7, url }, [])).toBeNull()
      expect(pageTarget({ tab: 7, url }, [{ id: 7, url }])).toEqual({ kind: 'focus', tab: 7 })
    }
  })

  test('a tab whose address Chrome does not tell is never taken for the page', () => {
    expect(pageTarget(page, [{ id: 7 }, { id: 8, url: undefined }])).toEqual({
      kind: 'open',
      url: URL_A,
    })
  })

  test('a page whose tab is not known, as from a sent message, is found by its address', () => {
    const at = { tab: null, url: URL_A }
    expect(pageTarget(at, [{ id: 5, url: 'https://example.com/notes' }])).toEqual({
      kind: 'focus',
      tab: 5,
    })
    expect(pageTarget(at, [])).toEqual({ kind: 'open', url: URL_A })
  })
})
