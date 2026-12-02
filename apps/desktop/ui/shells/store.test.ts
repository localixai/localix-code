//! The Store preserves keyed cards when it appends a page or receives a per-listing update.
import { expect, test } from 'bun:test'
import { one, open, source, sure } from '../test-page'
import type { Listing } from './store-entry'

test('a listing is rendered as text and its native state updates in place', async () => {
  const { window, close } = open()
  try {
    window.eval(await source('catalog/store.bundle.js'))
    const document = window.document
    const grid = document.createElement('div')
    grid.className = 'grid'
    document.body.append(grid)
    const first: Listing = { id: 'first', name: 'first', title: '<img>', what: 'plugin', trust: 3 }
    window.storeCards.mount(grid, [first], true, null, () => 'P', () => 200)
    const card = sure(grid.firstElementChild, 'the first card')
    expect(card.textContent).toContain('<img>')
    expect(card.querySelector('img')).toBeNull()
    window.storeCards.append(grid, [{ ...first, id: 'second', title: 'Second' }])
    expect(grid.children).toHaveLength(2)
    expect(grid.firstElementChild).toBe(card)
    window.storeCards.select(grid, 'first')
    expect(card.getAttribute('aria-selected')).toBe('true')
    window.storeCards.patch(grid, { id: 'first', busy: true })
    expect(one(card, '[role=progressbar]')).not.toBeNull()
    window.storeCards.clear(document.body)
    expect(grid.children).toHaveLength(0)
  } finally {
    await close()
  }
})
