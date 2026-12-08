/**
 * The controls an `interact` names, as the desktop's pages find them (`web_controls.rs`): fields
 * filled, then options picked, then clicks in order; a ref as `e12`, `@e12` or `[e12]`, or the
 * browser's own `back` and `reload`; else a control's exact name, the closest names on a miss.
 */
import { describe, expect, test } from 'bun:test'

import { controlRef, named, planActs, saidAct } from '../src/hands/controls.ts'

const elements = [
  { ref: 'e1', role: 'textbox', name: 'Email' },
  { ref: 'e2', role: 'button', name: 'Create account' },
  { ref: 'e3', role: 'button', name: 'Create' },
  { ref: 'e4', role: 'link', name: 'Help' },
  { ref: 'e5', role: 'link', name: 'help' },
]

describe('planActs', () => {
  test('fills, then selects, then clicks in order', () => {
    const acts = planActs({ click: ['e6', 'Done'], select: { e7: 'Large' }, fill: { e4: 'ada' } })
    expect(acts.map((act) => [act.op, act.at, act.value])).toEqual([
      ['type', 'e4', 'ada'],
      ['select', 'e7', 'Large'],
      ['click', 'e6', undefined],
      ['click', 'Done', undefined],
    ])
  })

  test('one click is a string', () => {
    expect(planActs({ click: 'e2' }).map((act) => act.at)).toEqual(['e2'])
  })

  test('a blank control is refused before anything is done', () => {
    expect(() => planActs({ fill: { e1: 'x' }, click: ' ' })).toThrow(
      "` ` is not a control's ref or name: the outline names them, `[e12]`",
    )
  })
})

describe('controlRef', () => {
  test('reads refs as the outline and a call give them', () => {
    expect(controlRef('e12')).toBe('e12')
    expect(controlRef(' @e12')).toBe('e12')
    expect(controlRef('[e12]')).toBe('e12')
    expect(controlRef('back')).toBe('back')
    expect(controlRef('reload')).toBe('reload')
    expect(controlRef('Create account')).toBeNull()
    expect(controlRef('e')).toBeNull()
  })
})

describe('named', () => {
  test('finds the one control of that exact name', () => {
    expect(named(elements, 'Create')).toEqual({ ref: 'e3' })
  })

  test('falls back to another case only when no name is exact', () => {
    expect(named(elements, 'email')).toEqual({ ref: 'e1' })
    expect(named(elements, 'HELP')).toEqual({
      why: '2 controls are named "HELP" (e4, e5): name one by its ref',
    })
  })

  test('a miss says the closest names', () => {
    expect(named(elements, 'reate')).toEqual({
      why: 'no control is named "reate"; the closest: "Create account" [e2], "Create" [e3]',
    })
    expect(named(elements, 'Pay')).toEqual({
      why: 'no control is named "Pay"; read the page for its refs',
    })
  })

  test('while a dialog covers the page only its controls are named', () => {
    const covered = [...elements, { ref: 'e9', role: 'button', name: 'Close', dialog: true }]
    expect(named(covered, 'Create')).toEqual({
      why: 'no control is named "Create"; read the page for its refs',
    })
    expect(named(covered, 'Close')).toEqual({ ref: 'e9' })
  })
})

describe('saidAct', () => {
  test('says each act by its ref and the name it was found by', () => {
    const [fill, select, click] = planActs({
      fill: { e1: 'x' },
      select: { Size: 'L' },
      click: 'Buy',
    })
    expect(fill && saidAct(fill, 'e1')).toBe('Filled e1.')
    expect(select && saidAct(select, 'e7')).toBe('Selected "L" in "Size" (e7).')
    expect(click && saidAct(click, 'Buy')).toBe('Clicked "Buy".')
  })
})
