/**
 * Starred and recent models: recents most recent first, without repeats, at most 8; a star added
 * at the end and removed anywhere; stored values that are not string lists read as empty; and only
 * an option whose category is `model` (on a session or on the new chat) counts as a model picked.
 */
import { describe, expect, test } from 'bun:test'

import type { OptionView, SessionId, ViewState } from '@localix-code/contracts'

import { ModelLists, pickedModel, stringList, withRecent } from '../src/settings/model-lists.ts'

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

  test('the stars kept in the setting go to localixd once, in order, and the setting clears', () => {
    let kept: unknown = ['a', 'b']
    const starred: string[] = []
    const lists = new ModelLists({
      state: () => state([]),
      recentStore: { get: () => undefined, update: () => Promise.resolve() },
      favorites: () => kept,
      writeFavorites: (list) => {
        kept = list
        return Promise.resolve()
      },
      changed: () => undefined,
      warn: () => undefined,
    })
    lists.carryFavorites((value) => starred.push(value))
    lists.carryFavorites((value) => starred.push(value))
    expect(starred).toEqual(['a', 'b'])
    expect(kept).toEqual([])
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
