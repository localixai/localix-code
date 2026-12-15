/**
 * GitHub's pure parts, without the network: the list and search paths, items parsed (pull
 * requests told from issues), rows (assigned to the person first), an item's text and its cap,
 * the cache that expires on read; and the cap a long text is cut at.
 */
import { describe, expect, test } from 'bun:test'

import { capText, MAX_HISTORY_BYTES } from '../src/context/cap-text.ts'
import {
  Expiring,
  itemRows,
  itemText,
  listPath,
  MAX_ISSUE_BYTES,
  parseList,
} from '../src/github/github-rows.ts'

const raw = (number: number, extra: Record<string, unknown> = {}) => ({
  number,
  title: `Item ${number}`,
  state: 'open',
  user: { login: 'ann' },
  updated_at: '2026-11-29T10:00:00Z',
  assignees: [],
  body: 'Body',
  ...extra,
})

describe('GitHub paths and rows', () => {
  test('open items newest first; typed text is a search in the repository', () => {
    expect(listPath('issues', 'o/r', '')).toBe(
      '/repos/o/r/issues?state=open&per_page=30&sort=created&direction=desc',
    )
    expect(listPath('pulls', 'o/r', ' cart bug ')).toBe(
      `/search/issues?q=${encodeURIComponent('repo:o/r is:pr cart bug')}&per_page=30`,
    )
  })

  test('the issues list leaves pull requests out; a search answer reads its items', () => {
    const list = [raw(1), raw(2, { pull_request: {} }), { nonsense: true }]
    expect(parseList(list, 'issues').map((item) => item.number)).toEqual([1])
    expect(parseList({ items: list }, 'pulls').map((item) => item.number)).toEqual([2])
  })

  test('rows: #number title, author · state · when, assigned to me first', () => {
    const items = parseList([raw(1), raw(2, { assignees: [{ login: 'me' }] })], 'issues')
    const now = Date.parse('2026-11-29T12:00:00Z')
    const rows = itemRows(items, { kind: 'issues', repo: 'o/r', me: 'me', now })
    expect(rows.map((row) => [row.label, row.detail, row.icon])).toEqual([
      ['#2 Item 2', 'ann · open · 2 h ago', 'issue'],
      ['#1 Item 1', 'ann · open · 2 h ago', 'issue'],
    ])
    expect(rows[0]?.ref).toEqual({ kind: 'issue', repo: 'o/r', number: 2, label: '#2 Item 2' })
  })

  test("an item's text: title, state, files, the latest ten comments, within its cap", () => {
    const [item] = parseList([raw(5, { pull_request: {} })], 'pulls')
    if (item === undefined) throw new Error('item')
    const comments = Array.from({ length: 12 }, (_, index) => ({ author: 'bo', body: `c${index}` }))
    const text = itemText('o/r', item, { comments, files: ['a.ts (+1 -0)'] })
    expect(text.startsWith('Pull request o/r#5: Item 5\nState: open · Author: ann')).toBe(true)
    expect(text).toContain('Changed files (1):\na.ts (+1 -0)')
    expect(text).toContain('Latest comments (10):')
    expect(text).not.toContain('c1\n')
    const huge = itemText(
      'o/r',
      { ...item, body: 'x\n'.repeat(40_000) },
      { comments: [], files: null },
    )
    expect(Buffer.byteLength(huge)).toBeLessThan(MAX_ISSUE_BYTES + 100)
    expect(huge.endsWith('cut at 32 KiB)')).toBe(true)
  })

  test('the cache answers within its time and drops an entry read after it', () => {
    const cache = new Expiring<number>(60_000)
    cache.set('a', 1, 0)
    expect(cache.get('a', 59_999)).toBe(1)
    expect(cache.get('a', 60_000)).toBeUndefined()
    expect(cache.get('a', 0)).toBeUndefined()
  })
})

test('a long text is cut at a line, saying where', () => {
  const text = capText('+x\n'.repeat(40_000), MAX_HISTORY_BYTES, 'commit')
  expect(Buffer.byteLength(text)).toBeLessThan(MAX_HISTORY_BYTES + 100)
  expect(text.endsWith('(the commit is longer; cut at 64 KiB)')).toBe(true)
  expect(capText('short', 10, 'x')).toBe('short')
})
