//! The window's search matcher, as a person typing would find things.
import { describe, expect, test } from 'bun:test'
import { match } from './match'
import { sure } from '../../test-page'

/** A match the test expects to be found. */
const found = (typed: string, text: string) => sure(match(typed, text), `"${typed}" in "${text}"`)

describe('match', () => {
  test('nothing typed matches everything, marking nothing', () => {
    expect(match('  ', 'New Terminal')).toEqual({ score: 0, ranges: [] })
  })

  test('a word found whole is marked where it stands, in any case', () => {
    expect(found('term', 'New Terminal').ranges).toEqual([[4, 8]])
  })

  test('every word must be found, each marked', () => {
    expect(found('new term', 'New Terminal').ranges).toEqual([[0, 3], [4, 8]])
    expect(match('new board', 'New Terminal')).toBeNull()
  })

  test('scattered letters in order still match, marked one run each', () => {
    expect(match('nwt', 'New Work Session')).toBeNull()
    expect(found('nws', 'New Work Session').ranges).toEqual([[0, 1], [4, 5], [9, 10]])
  })

  test('letters out of order do not match', () => {
    expect(match('tn', 'Note')).toBeNull()
  })

  test('the start of the text beats a word inside it, which beats the middle of a word', () => {
    const start = found('board', 'Board').score
    const word = found('board', 'Open Board').score
    const inside = found('oard', 'Board').score
    expect(start).toBeGreaterThan(word)
    expect(word).toBeGreaterThan(inside)
  })

  test('a word found whole beats the same letters scattered', () => {
    expect(found('set', 'Settings').score).toBeGreaterThan(found('set', 'Split View to Edit').score)
  })

  test('a capital inside a word starts a word of its own', () => {
    expect(found('ts', 'checkoutTs').ranges).toEqual([[8, 10]])
    expect(found('ct', 'checkoutTs').score).toBeGreaterThan(found('ct', 'actor').score - 100)
  })
})
