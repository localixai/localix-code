//! The window's search matcher, as a person typing would find things.
import { describe, expect, test } from 'bun:test'
import { match } from './match'

describe('match', () => {
  test('nothing typed matches everything, marking nothing', () => {
    expect(match('  ', 'New Terminal')).toEqual({ score: 0, ranges: [] })
  })

  test('a word found whole is marked where it stands, in any case', () => {
    expect(match('term', 'New Terminal').ranges).toEqual([[4, 8]])
  })

  test('every word must be found, each marked', () => {
    expect(match('new term', 'New Terminal').ranges).toEqual([[0, 3], [4, 8]])
    expect(match('new board', 'New Terminal')).toBeNull()
  })

  test('scattered letters in order still match, marked one run each', () => {
    expect(match('nwt', 'New Work Session')).toBeNull()
    expect(match('nws', 'New Work Session').ranges).toEqual([[0, 1], [4, 5], [9, 10]])
  })

  test('letters out of order do not match', () => {
    expect(match('tn', 'Note')).toBeNull()
  })

  test('the start of the text beats a word inside it, which beats the middle of a word', () => {
    const start = match('board', 'Board').score
    const word = match('board', 'Open Board').score
    const inside = match('oard', 'Board').score
    expect(start).toBeGreaterThan(word)
    expect(word).toBeGreaterThan(inside)
  })

  test('a word found whole beats the same letters scattered', () => {
    expect(match('set', 'Settings').score).toBeGreaterThan(match('set', 'Split View to Edit').score)
  })

  test('a capital inside a word starts a word of its own', () => {
    expect(match('ts', 'checkoutTs').ranges).toEqual([[8, 10]])
    expect(match('ct', 'checkoutTs').score).toBeGreaterThan(match('ct', 'actor').score - 100)
  })
})
