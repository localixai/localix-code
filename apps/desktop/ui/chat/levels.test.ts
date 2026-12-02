//! Reasoning levels read least to most, whichever way the agent listed them.
import { expect, test } from 'bun:test'
import { inRankOrder, isDefault, type Level } from './levels'

const names = (levels: readonly Level[]) => levels.map((level) => level.name ?? level.value)

test('levels listed most first are turned round; levels in order stay as they are', () => {
  const down = [{ value: 'max' }, { value: 'high' }, { value: 'medium' }, { value: 'low' }]
  expect(names(inRankOrder(down))).toEqual(['low', 'medium', 'high', 'max'])
  const up = [{ value: 'minimal', name: 'Minimal' }, { value: 'low', name: 'Low' }, { value: 'x-high', name: 'XHigh' }]
  expect(inRankOrder(up)).toEqual(up)
})

test('a level it does not know keeps its place, and the known ones are ranked around it', () => {
  const listed = [{ value: 'default', name: 'Default' }, { value: 'HIGH' }, { value: 'Low' }]
  expect(names(inRankOrder(listed))).toEqual(['Default', 'Low', 'HIGH'])
  expect(isDefault(listed[0])).toBe(true)
  expect(isDefault({ value: 'high' })).toBe(false)
})
