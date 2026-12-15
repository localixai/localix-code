/**
 * The workspace's layout is kept between visits: the side's and the chat's widths and the side's
 * view, each read only as far as it makes sense, so a stale or hand-edited key falls back to the
 * defaults, and a store that refuses a write keeps the layout for the visit.
 */
import { describe, expect, test } from 'bun:test'

import { createLayoutStore, layoutOf } from '../src/workspace/layout-store.ts'

const shelf = (kept: Record<string, string> = {}) => ({
  kept,
  getItem: (key: string) => kept[key] ?? null,
  setItem: (key: string, value: string) => {
    kept[key] = value
  },
})

describe('the layout kept between visits', () => {
  test('what is changed is written and read back on the next visit', () => {
    const keeping = shelf()
    const first = createLayoutStore(keeping, 'k')
    first.change({ side: 320 })
    first.change({ chat: 600, view: 'git' })
    expect(createLayoutStore(keeping, 'k').get()).toEqual({ side: 320, chat: 600, view: 'git' })
  })

  test('a part that does not read is left out, the rest kept', () => {
    expect(layoutOf({ side: 9000, chat: 500, view: 'board' })).toEqual({ chat: 500 })
    expect(layoutOf({ side: '300', chat: Number.NaN, view: 'files' })).toEqual({ view: 'files' })
    expect(layoutOf(null)).toEqual({})
    expect(createLayoutStore(shelf({ k: 'not json' }), 'k').get()).toEqual({})
  })

  test('a width out of bounds is not kept, and an unchanged layout is not written', () => {
    const keeping = shelf()
    const store = createLayoutStore(keeping, 'k')
    let told = 0
    store.subscribe(() => (told += 1))
    store.change({ side: 100 })
    expect(store.get()).toEqual({})
    store.change({ view: 'sessions' })
    store.change({ view: 'sessions' })
    expect(told).toBe(1)
  })

  test('a store that refuses writes keeps the layout for this visit', () => {
    const store = createLayoutStore(
      {
        getItem: () => null,
        setItem: () => {
          throw new Error('full')
        },
      },
      'k',
    )
    store.change({ side: 300 })
    expect(store.get()).toEqual({ side: 300 })
  })
})
