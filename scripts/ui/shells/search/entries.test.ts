//! What the window's search lists, from what the strip was told.
import { describe, expect, test } from 'bun:test'
import { counts, entries, search } from './entries'
import { sure } from '../../test-page'
import { nth } from '../../shared/nth'

const told = {
  project: '/p/shop',
  shown: 't1',
  tabs: [
    { key: 't1', kind: 'term', title: 'add a cart button', name: 'Claude Code', agent: 'claude', group: '/p/shop' },
    { key: 'w2', kind: 'term', title: 'zsh', work: 'Work Session 2', name: 'shell', group: '/p/shop' },
    { key: 'f3', kind: 'file', title: 'cart.ts', picture: 'ts', group: '/p/shop', of: 'w2' },
    { key: 't4', kind: 'term', title: 'other', group: '/p/blog' },
  ],
  places: [
    { key: '/p/shop', name: 'shop', folder: '/Users/me/p/shop' },
    { key: '/p/blog', name: 'blog', folder: '/Users/me/p/blog' },
  ],
  commands: [
    { id: 'new-terminal', title: 'New Terminal', group: 'Tabs', does: 'key new terminal' },
    { id: 'chat', title: 'Chat', group: 'Tabs', does: 'key new chat' },
  ],
  keys: { 'new-terminal': '⌥⌘T' },
  agents: [{ id: 'codex', name: 'Codex' }],
}

describe('entries', () => {
  const all = entries(told, { 'key new chat': 'chat' })

  test("the project's own sessions are listed, not another project's, nor a session's documents", () => {
    expect(all.filter((entry) => entry.scope === 'Sessions').map((entry) => entry.does))
      .toEqual(['show t1', 'show w2'])
  })

  test('a session is named as the side names it', () => {
    const agent = nth(all, 0), work = nth(all, 1)
    expect([agent.title, agent.detail]).toEqual(['Claude Code', 'add a cart button'])
    expect([work.title, work.detail]).toEqual(['Work Session 2', 'shell'])
  })

  test('a command carries its keys and draws the glyph of what it opens', () => {
    const terminal = sure(all.find((entry) => entry.id === 'c new-terminal'), 'New Terminal')
    expect(terminal.keys).toBe('⌥⌘T')
    expect(terminal.look).toEqual({ glyph: 'term' })
    expect(sure(all.find((entry) => entry.id === 'c chat'), 'the entry').look).toEqual({ glyph: 'chat' })
  })

  test('a project is shown by its place in the list, its folder from home', () => {
    const blog = sure(all.find((entry) => entry.id === 'p /p/blog'), 'the blog')
    expect(blog.does).toBe('project 1')
    expect(blog.detail).toBe('~/p/blog')
    expect(sure(all.find((entry) => entry.id === 'p /p/shop'), 'the entry').detail).toBe('~/p/shop · open')
  })

  test('an agent installed starts in a terminal', () => {
    expect(sure(all.find((entry) => entry.scope === 'Agents'), 'the entry').does).toBe('agent codex')
  })
})

describe('search', () => {
  const all = entries(told)

  test('the best match comes first, and each scope is counted', () => {
    const found = search(all, 'term')
    expect(nth(found, 0).title).toBe('New Terminal')
    expect(counts(found).Commands).toBe(1)
  })

  test('words found only in the detail still find the entry, below a title match', () => {
    const found = search(all, 'cart')
    expect(found.map((entry) => entry.title)).toEqual(['Claude Code'])
    expect(nth(found, 0).ranges).toEqual([])
  })

  test('the detail answers only with whole words, never with scattered letters', () => {
    // "cbt" is scattered in "add a cart button", a session's detail, and whole in nothing.
    expect(search(all, 'cbt')).toEqual([])
    expect(search(all, 'cart button').map((entry) => entry.title)).toEqual(['Claude Code'])
  })

  test('a tie keeps the list order', () => {
    const found = search(all, 'new')
    expect(found.map((entry) => entry.id).slice(0, 2)).toEqual(['c new-terminal', 'a codex'])
  })
})
