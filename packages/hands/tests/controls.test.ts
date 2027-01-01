/**
 * The controls an `interact` names: fields filled, options picked, files given, then the pointer in
 * order; a ref as `e12`, `@e12` or `[e12]`, a frame's `f2e12`, a point, or the browser's own; else
 * a control's name, but for its case and the signs around it: the one the act fits, near before
 * far, one of links that lead to one place; several told apart by their rows, the closest names on
 * a miss.
 */
import { describe, expect, test } from 'bun:test'

import { controlRef, named, planActs, saidAct } from '../src/controls.ts'

const elements = [
  { ref: 'e1', role: 'textbox', name: 'Email' },
  { ref: 'e2', role: 'button', name: 'Create account' },
  { ref: 'e3', role: 'button', name: 'Create' },
  { ref: 'e4', role: 'link', name: 'Help' },
  { ref: 'e5', role: 'link', name: 'help' },
]

/** What is said of a name nothing is like. */
const FURTHER = 'read the page for its refs, or `find` it: a long list draws a row only near it'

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

  test('the pointer rests, clicks, double-clicks, right-clicks, then drags', () => {
    const acts = planActs({
      drag: { e3: 'e9' },
      right_click: 'e8',
      double_click: 'e7',
      click: 'e6',
      hover: 'e5',
      upload: { e4: ['a.png', 'b.png'] },
    })
    expect(acts.map((act) => [act.op, act.at])).toEqual([
      ['upload', 'e4'],
      ['hover', 'e5'],
      ['click', 'e6'],
      ['double', 'e7'],
      ['context', 'e8'],
      ['drag', 'e3'],
    ])
    expect(acts.at(0)?.value).toBe('a.png\nb.png')
    expect(acts.at(-1)?.to).toBe('e9')
  })

  test('a value may be a number or a truth, as models write them', () => {
    expect(planActs({ fill: { e1: 4, e2: true } }).map((act) => act.value)).toEqual(['4', 'true'])
  })

  test('quotes around a name are not part of it', () => {
    const acts = planActs({ click: ['"Create account"', '“Далее”'], drag: { "'Card'": '"Done"' } })
    expect(acts.map((act) => act.at)).toEqual(['Create account', 'Далее', 'Card'])
    expect(acts.at(-1)?.to).toBe('Done')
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
    expect(controlRef('forward')).toBe('forward')
    expect(controlRef('[f12e3]')).toBe('f12e3')
    expect(controlRef('Create account')).toBeNull()
    expect(controlRef('e')).toBeNull()
  })

  test('reads a point as an agent writes one, and no name for one', () => {
    expect(controlRef('at 640,380')).toBe('at 640,380')
    expect(controlRef('at (640, 380.5)')).toBe('at 640,380.5')
    expect(controlRef('1,000')).toBeNull()
    expect(controlRef('at home')).toBeNull()
  })
})

/** Two links of one name, the second leading `to`. */
const links = (to: string) => [
  { ref: 'e1', role: 'link', name: 'Rake', to: '/rake' },
  { ref: 'e2', role: 'link', name: 'Rake', to },
]

describe('named', () => {
  test('finds the one control of that exact name', () => {
    expect(named(elements, 'Create')).toEqual({ ref: 'e3' })
  })

  test('falls back to another case only when no name is exact', () => {
    expect(named(elements, 'email')).toEqual({ ref: 'e1' })
    expect(named(elements, 'HELP')).toEqual({
      why: '2 controls are named "HELP": e4, e5: name one by its ref',
    })
  })

  test('the signs a page writes around a name are not it', () => {
    const field = [{ ref: 'e1', role: 'textbox', name: 'Your email *' }]
    expect(named(field, 'Your email')).toEqual({ ref: 'e1' })
    expect(named(field, 'your email:')).toEqual({ ref: 'e1' })
  })

  test('of several, the one the act is meant for, and the near before the far', () => {
    const both = [
      { ref: 'e1', role: 'button', name: 'Email' },
      { ref: 'e2', role: 'textbox', name: 'Email' },
    ]
    expect(named(both, 'Email', 'type')).toEqual({ ref: 'e2' })
    const far = [
      { ref: 'e1', role: 'button', name: 'Save' },
      { ref: 'e2', role: 'button', name: 'Save', away: true },
      { ref: 'e3', role: 'text', name: 'Save' },
    ]
    expect(named(far, 'Save')).toEqual({ ref: 'e1' })
  })

  test('links of one name that lead to one place are one link', () => {
    expect(named(links('/rake'), 'Rake')).toEqual({ ref: 'e1' })
    expect(named(links('/other'), 'Rake')).toHaveProperty('why')
  })

  test('like controls are told apart by the words of their rows', () => {
    const rows = [
      { ref: 'e2', role: 'button', name: 'Remove', of: 'Dana Whitfield' },
      { ref: 'e3', role: 'button', name: 'Remove', of: 'Greg Olsen' },
    ]
    expect(named(rows, 'Remove')).toEqual({
      why: '2 controls are named "Remove": e2 (Dana Whitfield), e3 (Greg Olsen): name one by its ref',
    })
  })

  test('a row is called by its first cell', () => {
    const files = [
      { ref: 'e1', role: 'row', name: 'note.txt | Today | 4 bytes' },
      { ref: 'e3', role: 'row', name: 'note.txt.bak | Today | 4 bytes' },
    ]
    expect(named(files, 'note.txt')).toEqual({ ref: 'e1' })
  })

  test('a miss says the closest names', () => {
    expect(named(elements, 'reate')).toEqual({
      why: 'no control is named "reate"; the closest: "Create account" [e2], "Create" [e3]',
    })
    expect(named(elements, 'Pay')).toEqual({
      why: `no control is named "Pay"; ${FURTHER}`,
    })
  })

  test('while a dialog covers the page only its controls are named', () => {
    const covered = [...elements, { ref: 'e9', role: 'button', name: 'Close', dialog: true }]
    expect(named(covered, 'Create')).toEqual({
      why: `no control is named "Create"; ${FURTHER}`,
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
    const [drag] = planActs({ drag: { e3: 'e9' } })
    expect(drag && saidAct(drag, 'e3')).toBe('Dragged e3 to e9.')
  })
})

test('a control with no name is meant by what it is, where one alone is that', () => {
  const search = { ref: 'e8', role: 'searchbox', name: '' }
  const all = [...elements, search]
  for (const name of ['Search', 'search field', 'searchbox', 'Search box']) {
    expect(named(all, name, 'type')).toEqual({ ref: 'e8' })
  }
  // Words that only say it are no field, and a control of that name is meant before it.
  expect(named([...all, { ref: 'e9', role: 'text', name: 'Search' }], 'Search', 'type')).toEqual({
    ref: 'e8',
  })
  const button = { ref: 'e7', role: 'button', name: 'Search' }
  expect(named([...all, button], 'Search')).toEqual({ ref: 'e7' })
  expect(named([...all, { ...search, ref: 'e9' }], 'Search', 'type')).toHaveProperty('why')
  // With a name of its own the outline's word is as good, to write in; a press is not guessed at.
  const slider = { ref: 'e7', role: 'slider', name: 'Volume' }
  expect(named([...elements, slider], 'slider', 'type')).toEqual({ ref: 'e7' })
  expect(named([...elements, slider], 'slider')).toHaveProperty('why')
})
