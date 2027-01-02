/**
 * An answer said aloud is found by its number or its words, and never guessed: what may say the
 * opposite, or fits two answers, picks none.
 */
import { expect, test } from 'bun:test'

import { choiceIn, choicesIn, numberIn } from '../src/voice/spoken-choice.ts'
import { isAlways, stepIn } from '../src/voice/spoken-words.ts'

const STORES = ['Postgres (Recommended)', 'SQLite', 'Keep it in memory', 'Do not use a store']

test('an answer is picked by its number, however it is said', () => {
  for (const said of ['2', 'two', 'The second one.', 'option two', 'go with 2'])
    expect([said, choiceIn(said, STORES)]).toEqual([said, 1])
  expect(choiceIn('the last one', STORES)).toBe(3)
  expect(choiceIn('one', STORES)).toBe(0)
  expect(choiceIn('seven', STORES)).toBeNull()
})

test('an answer is picked by words that are of it alone', () => {
  expect(choiceIn('Postgres', STORES)).toBe(0)
  expect(choiceIn("let's go with SQLite", STORES)).toBe(1)
  expect(choiceIn('in memory', STORES)).toBe(2)
  expect(choiceIn('Yep', ['Yes', 'No'])).toBe(0)
})

test('what may say the opposite, or fits two, is no pick', () => {
  for (const said of ['not Postgres', 'Postgres is slow', 'use', 'it', '', 'mysql'])
    expect([said, choiceIn(said, STORES)]).toEqual([said, null])
  expect(choiceIn('blue', ['Dark blue', 'Light blue'])).toBeNull()
})

test('several are said together, and one that is none spoils them all', () => {
  expect(choicesIn('one and three', STORES)).toEqual([0, 2])
  expect(choicesIn('first, second and third', STORES)).toEqual([0, 1, 2])
  expect(choicesIn('SQLite and in memory', STORES)).toEqual([1, 2])
  expect(choicesIn('all of them', STORES)).toEqual([0, 1, 2, 3])
  expect(choicesIn('one and mysql', STORES)).toBeNull()
  expect(choicesIn('Salt and pepper', ['Salt and pepper', 'Oil'])).toEqual([0])
})

test('numbers, a yes for good, and the way through steps', () => {
  expect([numberIn('42'), numberIn('five'), numberIn('a lot')]).toEqual([42, 5, null])
  expect([isAlways('Always allow'), isAlways('Allow always.'), isAlways('yes')]).toEqual([
    true,
    true,
    false,
  ])
  expect(['Next', 'done', 'go back', 'skip it', 'one'].map(stepIn)).toEqual([
    'next',
    'next',
    'back',
    'skip',
    null,
  ])
})
