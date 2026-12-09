/**
 * The starred models, kept by localixd for every client: asked once it is ready, a star shown at
 * once and sent, the daemon's word the list that stays, another client's change followed, and a
 * refused star said and the list asked again.
 */
import { describe, expect, test } from 'bun:test'

import { Driver, plain } from './support/driver.ts'

const favourites = (driver: Driver) => plain(driver.replayed().favourites)

describe('the starred models', () => {
  test('are asked of localixd once it is ready, and shown as it answers', () => {
    const driver = new Driver().ready()
    expect(driver.count('_ai.localix/models/favorites')).toBe(1)
    driver.answer('_ai.localix/models/favorites', {
      favorites: ['claude-acp/opus', 'codex-acp/high'],
    })
    expect(favourites(driver)).toEqual(['claude-acp/opus', 'codex-acp/high'])
  })

  test('a star shows at once, is sent, and the answer is the list that stays', () => {
    const driver = new Driver().ready()
    driver.answer('_ai.localix/models/favorites', { favorites: ['a'] })
    driver.intent({ type: 'model.favorite', value: 'b', on: true })
    expect(favourites(driver)).toEqual(['a', 'b'])
    expect(driver.last('_ai.localix/models/favorite')?.params).toEqual({ value: 'b', on: true })
    driver.answer('_ai.localix/models/favorite', { favorites: ['a', 'b'] })
    driver.intent({ type: 'model.favorite', value: 'a', on: false })
    expect(favourites(driver)).toEqual(['b'])
  })

  test('another client’s change is followed', () => {
    const driver = new Driver().ready()
    driver.line({
      jsonrpc: '2.0',
      method: '_ai.localix/models/favorites_changed',
      params: { favorites: ['x'] },
    })
    expect(favourites(driver)).toEqual(['x'])
  })

  test('a refused star is said, and the list is asked again', () => {
    const driver = new Driver().ready()
    driver.answer('_ai.localix/models/favorites', { favorites: [] })
    driver.intent({ type: 'model.favorite', value: 'b', on: true })
    const effects = driver.fail('_ai.localix/models/favorite', -32602, 'Invalid params')
    expect(effects.some((effect) => 'text' in effect && effect.text.includes('starred'))).toBe(true)
    expect(driver.count('_ai.localix/models/favorites')).toBe(2)
  })

  test('a list not read is said and not asked again on this link', () => {
    const driver = new Driver().ready()
    driver.fail('_ai.localix/models/favorites', -32601, 'Method not found')
    expect(driver.count('_ai.localix/models/favorites')).toBe(1)
  })
})
