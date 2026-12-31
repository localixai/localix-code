/** A control known by a part of what it is called: what shows a thing by any of its words, what does something by its own alone. */
import { describe, expect, test } from 'bun:test'

import { byName } from '../src/acting.ts'
import type { Control } from '../src/control.ts'
import { named } from '../src/controls.ts'
import type { PagePort, Snapshot } from '../src/page.ts'

const one = (ref: string, role: string, name: string, more: Partial<Control> = {}): Control => ({
  ref,
  role,
  name,
  ...more,
})

const CHATS = [
  one('e1', 'searchbox', 'Search'),
  one('e3', 'option', 'Anna Kosta Hello!', { parts: ['Anna Kosta', 'Hello!'] }),
  one('e4', 'option', 'Anna Smith Hello!'),
  one('e5', 'option', '2 unread Clara Hugo I booked a table'),
  one('e6', 'option', '1 unread Victor Hugo Can you send'),
  one('e7', 'button', 'Delete All'),
  one('e8', 'button', 'Today, 3 reminders'),
  one('e9', 'textbox', 'Phone number'),
  one('e10', 'switch', 'Show the date'),
]

const refOf = (name: string, op: Parameters<typeof named>[2] = 'click') => {
  const found = named(CHATS, name, op)
  return 'ref' in found ? found.ref : found.why
}

describe('a control by a part of its name', () => {
  test('a row is known by the words it begins with, or by any it has', () => {
    expect(refOf('Anna Smith')).toBe('e4')
    expect(refOf('Clara Hugo')).toBe('e5')
    expect(named(CHATS, 'Anna Smith')).toEqual({
      ref: 'e4',
      near: 'option “Anna Smith Hello!”',
    })
  })

  test('of several that have the words none is taken, nor one that has them further down its list', () => {
    expect(refOf('Anna')).toStartWith('no control is named "Anna"; the closest: "Anna Kosta')
    expect(refOf('Hugo')).toStartWith('no control is named "Hugo"')
    const twice = [...CHATS, one('e30', 'option', 'Anna Smith, the other', { away: true })]
    expect(named(twice, 'Anna Smith')).toMatchObject({ ref: 'e30' })
    const thrice = [...CHATS, one('e30', 'option', 'Anna Smith Bye', { away: true })]
    expect(named(thrice, 'Anna Smith')).toHaveProperty('why')
  })

  test('one word is a name only where it stands apart: Anna is not Anna Smith', () => {
    const alone = [one('e1', 'row', 'Anna Smith See you', { parts: ['Anna Smith', 'See you'] })]
    expect(named(alone, 'Anna')).toHaveProperty('why')
    expect(named(alone, 'Smith')).toHaveProperty('why')
    expect(named(alone, 'Anna Smith')).toMatchObject({ ref: 'e1' })
    const anna = [...alone, one('e2', 'row', 'Anna Hi', { parts: ['Anna', 'Hi'] })]
    expect(named(anna, 'Anna')).toMatchObject({ ref: 'e2' })
    const express = [one('e3', 'radio', 'Express, next day')]
    expect(named(express, 'Express')).toMatchObject({ ref: 'e3' })
    expect(named(express, 'Express', 'type')).toMatchObject({ ref: 'e3' })
  })

  test('what does something is known by its own words, less its count', () => {
    for (const name of [
      'Delete: all 214 messages',
      'Delete – for everyone',
      'Delete (All)',
      'Delete, then empty',
    ])
      expect([name, 'ref' in named([one('e1', 'button', name)], 'Delete')]).toEqual([name, false])
    for (const name of ['Delete (3)', 'Delete, 12 items', 'Delete: 5', 'Delete…'])
      expect([name, 'ref' in named([one('e1', 'button', name)], 'Delete')]).toEqual([name, true])
    expect(refOf('Delete')).toStartWith('no control is named "Delete"; the closest: "Delete All"')
    expect(refOf('Today')).toBe('e8')
    expect(refOf('date')).toStartWith('no control is named "date"')
  })

  test('a part of a word, or a letter or two, is no name', () => {
    expect(refOf('Ann')).toStartWith('no control is named')
    expect(refOf('An')).toStartWith('no control is named')
  })

  test('a field is known by the words of its label, where something is written', () => {
    expect(refOf('Phone', 'type')).toBe('e9')
    expect(refOf('Anna Smith', 'type')).toStartWith('no control is named')
  })

  test('one that is called so whole is meant before one that comes near', () => {
    expect(named([...CHATS, one('e20', 'link', 'Anna Smith')], 'Anna Smith')).toEqual({
      ref: 'e20',
    })
  })

  test('of a row and the text under it that are called the same, a press is on the row', () => {
    const note = [one('e1', 'row', 'Groceries'), one('e2', 'textbox', '', { says: 'Groceries' })]
    expect(named(note, 'Groceries')).toEqual({ ref: 'e1' })
    expect(named(note, 'Groceries', 'type')).toEqual({ ref: 'e2' })
  })
})

const seen = (elements: readonly Control[]): Snapshot => ({
  epoch: '1',
  title: '',
  url: '',
  outline: '',
  elements,
})

test('the one that is called so is waited for a moment, before one that comes near is taken', async () => {
  const page = (looks: readonly Snapshot[]) => {
    let at = 0
    return {
      snapshot: async () => looks[Math.min(at, looks.length - 1)] ?? seen([]),
      changed: async () => void (at += 1),
    } as unknown as PagePort
  }
  const near = seen([one('e4', 'option', 'Anna Smith Hello!')])
  const come = seen([one('e4', 'option', 'Anna Smith Hello!'), one('e9', 'button', 'Anna Smith')])
  expect(await byName(page([near, come]), 'Anna Smith', 'click')).toEqual({ ref: 'e9', epoch: '1' })
  expect(await byName(page([near]), 'Anna Smith', 'click')).toEqual({
    ref: 'e4',
    epoch: '1',
    near: 'option “Anna Smith Hello!”',
  })
})

test('one that comes near is looked for in all of a list that has more than is in sight', async () => {
  const [near, further] = [
    one('e4', 'option', 'Anna Smith Hello!'),
    one('e9', 'option', 'Anna Smith Bye', { away: true }),
  ]
  const asked: unknown[] = []
  const page = {
    snapshot: async (wants: { readonly all?: boolean }) => {
      asked.push(wants.all === true)
      return { ...seen(wants.all === true ? [near, further] : [near]), cut: true }
    },
    changed: async () => undefined,
  } as unknown as PagePort
  expect(await byName(page, 'Anna Smith', 'click')).toHaveProperty('why')
  expect(asked.slice(0, 2)).toEqual([false, true])
})
