/**
 * The probe's replies read at the edge: a snapshot of the shape its readers need is taken, one
 * that is not is an error that says what is missing.
 */
import { describe, expect, test } from 'bun:test'

import {
  readActed,
  readPageText,
  readSelection,
  readSettled,
  readSnapshot,
  readSought,
  readStand,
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

  test('a settle that names no navigation is none, and says what a press hit instead', () => {
    expect(readSettled({ navigating: true })).toEqual({ navigating: true, strayed: null })
    expect(readSettled(null)).toEqual({ navigating: false, strayed: null })
    expect(readSettled({ strayed: 'div "Ad"' }).strayed).toBe('div "Ad"')
  })

  test('an act says a dropdown the page drew itself, and nothing of any other', () => {
    expect(readActed({ ok: true })).toEqual({})
    expect(readActed({ ok: true, drawn: { open: true, typed: false } })).toEqual({
      drawn: { open: true, typed: false },
    })
  })

  test('a scroll says where it stands, a look for a text how it came out', () => {
    expect(readStand({ moved: true, at: 1, of: 9 })).toEqual({ moved: true, at: 1, of: 9 })
    expect(() => readStand({ moved: true })).toThrow('no `at`')
    expect(readSought({ found: 'folded', screens: 2 })).toEqual({ found: 'folded', screens: 2 })
    expect(() => readSought({ found: 'maybe', screens: 2 })).toThrow('is not one')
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
