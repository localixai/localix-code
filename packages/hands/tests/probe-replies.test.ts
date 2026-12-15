/**
 * The probe's replies read at the edge: a snapshot of the shape its readers need is taken, one
 * that is not is an error that says what is missing.
 */
import { describe, expect, test } from 'bun:test'

import {
  readNavigating,
  readPageText,
  readSelection,
  readSnapshot,
  readWaited,
} from '../src/probe-replies.ts'

describe('readSnapshot', () => {
  test('keeps what reading and acting need', () => {
    const snap = readSnapshot({
      epoch: '1',
      url: 'https://x/',
      title: 'X',
      outline: '- button "Go" [ref=e1]',
      elements: [{ ref: 'e1', role: 'button', name: 'Go', dialog: true, states: ['below'] }],
      busy: false,
    })
    expect(snap.elements).toEqual([{ ref: 'e1', role: 'button', name: 'Go', dialog: true }])
  })

  test('refuses what is not one', () => {
    expect(() => readSnapshot(null)).toThrow('the page has no body yet')
    expect(() => readSnapshot({ elements: [] })).toThrow("the probe's reply has no `epoch`")
    expect(() => readPageText({ text: 'a', offset: '0', total: 1 })).toThrow('no `offset`')
  })

  test('a settle that names no navigation is none', () => {
    expect(readNavigating({ navigating: true })).toBe(true)
    expect(readNavigating(null)).toBe(false)
  })

  test("a wait's reply says whether the text showed", () => {
    expect(readWaited({ shown: true, ms: 200 })).toEqual({ shown: true, ms: 200 })
    expect(() => readWaited({ ms: 1 })).toThrow("the probe's wait reply is not one")
  })

  test("a selection's reply is text, or says it is none", () => {
    expect(readSelection('Total')).toBe('Total')
    expect(() => readSelection(42)).toThrow("the probe's selection is no text")
  })
})
