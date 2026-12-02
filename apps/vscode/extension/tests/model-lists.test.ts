/**
 * Starred and recent models: recents most recent first, without repeats, at most 8; a star added
 * at the end and removed anywhere; stored values that are not string lists read as empty; and only
 * an option whose category is `model` (on a session or on the new chat) counts as a model picked.
 */
import { describe, expect, test } from 'bun:test'

import type { OptionView, SessionId, ViewState } from '@localix-code/contracts'

import { pickedModel, stringList, withFavorite, withRecent } from '../src/settings/model-lists.ts'

const select = (id: string, category: string | null): OptionView =>
  ({
    kind: 'select',
    id,
    name: id,
    category,
    value: '',
    choices: { kind: 'flat', options: [] },
  }) as unknown as OptionView

const state = (options: readonly OptionView[]): ViewState =>
  ({
    draft: { harness: null, options, commands: [], loading: false },
    open: {},
  }) as unknown as ViewState

describe('model lists', () => {
  test('recents: most recent first, no repeats, at most 8', () => {
    expect(withRecent(['a', 'b', 'c'], 'b')).toEqual(['b', 'a', 'c'])
    const full = ['1', '2', '3', '4', '5', '6', '7', '8']
    expect(withRecent(full, 'x')).toEqual(['x', '1', '2', '3', '4', '5', '6', '7'])
  })

  test('favourites: added at the end once, removed anywhere', () => {
    expect(withFavorite(['a'], 'b', true)).toEqual(['a', 'b'])
    expect(withFavorite(['a', 'b'], 'a', true)).toEqual(['b', 'a'])
    expect(withFavorite(['a', 'b'], 'a', false)).toEqual(['b'])
  })

  test('stored values that are not string lists read as empty', () => {
    expect(stringList(['a', 1, 'b'])).toEqual(['a', 'b'])
    expect(stringList('a')).toEqual([])
    expect(stringList(undefined)).toEqual([])
  })

  test('only the model option counts', () => {
    const view = state([select('model', 'model'), select('mode', 'mode')])
    expect(pickedModel(view, null, 'model', 'opus')).toBe('opus')
    expect(pickedModel(view, null, 'mode', 'plan')).toBeNull()
    expect(pickedModel(view, null, 'model', true)).toBeNull()
    expect(pickedModel(view, 's1' as SessionId, 'model', 'opus')).toBeNull()
  })
})
