/**
 * A form read as a set of questions: a choice field starts a step, an optional text field after
 * it is that question's own answer, any other field makes it a plain form; what a step holds, and
 * which values are sent.
 */
import { expect, test } from 'bun:test'

import type { FormField } from '@localix-code/contracts'

import { answered, pickedOf, questionSteps, sendable } from '../src/lib/question-steps.ts'

function field(name: string, type: FormField['type'], fields: Partial<FormField> = {}): FormField {
  const choices =
    type === 'choice' || type === 'choices' ? [{ value: 'A', label: 'A', description: null }] : []
  return {
    name,
    title: name,
    description: null,
    type,
    required: false,
    secret: false,
    choices,
    initial: null,
    ...fields,
  }
}

test('choices start steps, and a text field after one is its own answer', () => {
  const steps = questionSteps([
    field('q0', 'choice'),
    field('q0_own', 'string'),
    field('q1', 'choices'),
  ])
  expect(steps?.map((step) => [step.field.name, step.many, step.own?.name ?? null])).toEqual([
    ['q0', false, 'q0_own'],
    ['q1', true, null],
  ])
})

test('anything else is a plain form', () => {
  expect(questionSteps([field('n', 'integer')])).toBeNull()
  expect(questionSteps([field('s', 'string')])).toBeNull()
  expect(
    questionSteps([field('q', 'choice'), field('a', 'string'), field('b', 'string')]),
  ).toBeNull()
  expect(questionSteps([field('q', 'choice'), field('a', 'string', { required: true })])).toBeNull()
  expect(questionSteps([field('q', 'choice', { choices: [] })])).toBeNull()
  expect(questionSteps([])).toBeNull()
})

test('a step is answered by a pick or by words of the person’s own', () => {
  const [step] = questionSteps([field('q', 'choice'), field('own', 'string')]) ?? []
  if (!step) throw new Error('no step')
  expect(answered(step, {})).toBe(false)
  expect(answered(step, { own: '  ' })).toBe(false)
  expect(answered(step, { own: 'mine' })).toBe(true)
  expect(answered(step, { q: 'A' })).toBe(true)
  expect(pickedOf({ q: ['A', 'B'] }, 'q')).toEqual(['A', 'B'])
  expect(pickedOf({ q: '' }, 'q')).toEqual([])
})

test('empty answers are not sent', () => {
  expect(sendable({ a: 'x ', b: '', c: [], d: ['y'], e: 0, f: false })).toEqual({
    a: 'x',
    d: ['y'],
    e: 0,
    f: false,
  })
})
