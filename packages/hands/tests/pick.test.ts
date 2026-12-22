/**
 * An option picked in a dropdown the page drew itself, as a person picks one: opened, looked at,
 * typed into where it is typed into, and the option pressed; one it has not is said with those it
 * has.
 */
import { describe, expect, test } from 'bun:test'

import { runInteract } from '../src/interact.ts'
import { fakePage, read, snapshot } from './support/page-port.ts'

/** Options by their names, their refs from `e20`. */
const list = (names: readonly string[]) =>
  names.map((name, at) => ({ ref: `e${20 + at}`, role: 'option', name }))

/** A page with such a dropdown: open or not, typed into or not, and what it shows at each look. */
const drawn = (open: boolean, typed: boolean, shown: () => readonly string[]) => {
  const fake = fakePage({
    snapshot: async () => ({ ...snapshot, elements: list(shown()) }),
    act: async (act) => {
      fake.asked.push(`${act.op} ${act.ref}${act.value === undefined ? '' : ` ${act.value}`}`)
      return act.op === 'select' ? { drawn: { open, typed } } : {}
    },
  })
  return fake
}

describe('runInteract, a dropdown the page drew itself', () => {
  test('it is opened, and its option pressed', async () => {
    const { page, asked } = drawn(false, false, () => ['Small', 'Large'])
    const done = await runInteract(page, { select: { e7: 'large' } }, null, read('1'))
    expect(asked).toEqual(['select e7 large', 'click e7', 'click e21'])
    expect(done.report).toBe('Selected "large" in e7.')
  })

  test('one that is typed into is given the words when it does not show the option', async () => {
    let typed = false
    const { page, asked } = drawn(true, true, () => {
      if (!typed) return ((typed = true), ['Paphos'])
      return ['Limassol']
    })
    await runInteract(page, { select: { e7: 'Limassol' } }, null, read('1'))
    expect(asked).toEqual(['select e7 Limassol', 'type e7 Limassol', 'click e20'])
  })

  test('an option it has not is said with those it has', async () => {
    const { page } = drawn(false, false, () => ['Small', 'Large'])
    const done = await runInteract(page, { select: { e7: 'Huge' } }, null, read('1'))
    expect(done.missed).toBe(true)
    expect(done.report).toContain('no option "Huge": its options are: Small, Large')
  })
})
