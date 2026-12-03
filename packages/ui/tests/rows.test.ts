/**
 * Transcript items read into rows: tool calls into chains, thoughts inside a chain as steps,
 * a subagent's calls under their parent, empty text skipped.
 */
import { expect, test } from 'bun:test'

import { chainTools, lastAnswer, toRows } from '../src/lib/rows.ts'
import { id, text, thought, tool, user } from './support/items.ts'

const shape = (items: Parameters<typeof toRows>[0]) =>
  toRows(items).map((row) =>
    'steps' in row
      ? `chain(${row.steps.map((s) => ('tool' in s ? s.tool.id : `~${s.thought.id}`)).join(',')})`
      : row.id,
  )

test('a run of calls is one chain; text ends it', () => {
  expect(shape([user('u'), tool('a'), tool('b'), text('t'), tool('c')])).toEqual([
    'u',
    'chain(a,b)',
    't',
    'chain(c)',
  ])
})

test('a thought before the first call stands alone, one between calls is a step', () => {
  expect(shape([user('u'), thought('h1'), tool('a'), thought('h2'), tool('b')])).toEqual([
    'u',
    'h1',
    'chain(a,~h2,b)',
  ])
})

test('empty text does not break a chain', () => {
  expect(shape([tool('a'), text('e', '  '), tool('b')])).toEqual(['chain(a,b)'])
})

test('a subagent’s calls sit under their parent', () => {
  const rows = toRows([
    tool('task'),
    tool('sub1', { parent: id('task') }),
    tool('sub2', { parent: id('task') }),
    tool('next'),
  ])
  const chain = rows[0]
  if (!chain || !('steps' in chain)) throw new Error('no chain')
  expect(chainTools(chain.steps).map((t) => String(t.id))).toEqual(['task', 'next'])
  const first = chain.steps[0]
  expect(first && 'children' in first ? first.children.map((c) => String(c.id)) : []).toEqual([
    'sub1',
    'sub2',
  ])
})

test('a call that launched a subagent stands alone, between the runs around it', () => {
  const rows = toRows([tool('a'), tool('agent'), tool('b'), tool('c')], new Set(['agent']))
  expect(
    rows.map((row) => ('steps' in row ? chainTools(row.steps).map((t) => String(t.id)) : [])),
  ).toEqual([['a'], ['agent'], ['b', 'c']])
})

test('a call whose parent is not here stays in the run', () => {
  expect(shape([tool('orphan', { parent: id('gone') })])).toEqual(['chain(orphan)'])
})

test('items keep their identity in rows', () => {
  const item = text('t')
  const row = toRows([item])[0]
  const drawn: unknown = row && 'item' in row ? row.item : null
  expect(drawn).toBe(item)
})

const answerOf = (items: Parameters<typeof toRows>[0]) => lastAnswer(toRows(items))

test("the last answer is the agent's last words, whatever follows them", () => {
  // A turn's changes card or a chain of calls after the words does not take their place.
  expect(answerOf([user('u'), text('t1'), tool('a'), text('t2'), tool('b')])).toBe(id('t2'))
  expect(answerOf([user('u'), text('t1')])).toBe(id('t1'))
  // Words still streaming keep no actions yet, so they are not the last answer.
  expect(answerOf([user('u'), text('t1'), text('t2', 'more', true)])).toBe(id('t1'))
  expect(answerOf([user('u'), tool('a')])).toBeNull()
})
