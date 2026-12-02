/**
 * The subagents' strip in words: which subagents it lists (since the person's last message, and
 * any still at work), their tree, the one the folded line speaks of, steps and a report's line.
 */
import { expect, test } from 'bun:test'

import type { Item, SubagentView } from '@localix-code/contracts'

import { agentTree, headOf, listedSubagents, reportLine, stepCount } from '../src/lib/agent-tree.ts'
import { text, tool, user } from './support/items.ts'

function agent(id: string, fields: Partial<SubagentView> = {}): SubagentView {
  return {
    id,
    name: id,
    title: `task of ${id}`,
    phase: 'done',
    background: false,
    parent: null,
    startedAt: 1000,
    endedAt: 13_000,
    report: null,
    stop: 'call',
    ...fields,
  }
}

const mine = (item: Item, subagent: string): Item => ({ ...item, subagent })

test('the strip lists the turn since the last message, and work still going', () => {
  const items = [user('u1'), tool('A'), text('t'), user('u2'), tool('B'), tool('C')]
  const all = [agent('A'), agent('Z', { phase: 'running' }), agent('B'), agent('C')]
  expect(listedSubagents(all, items).map((one) => one.id)).toEqual(['Z', 'B', 'C'])
  expect(listedSubagents([agent('A', { phase: 'running' })], items)).toHaveLength(1)
  expect(listedSubagents(all, []).map((one) => one.id)).toEqual(['Z'])
})

test('they stand as a tree, children under the one that launched them', () => {
  const listed = [
    agent('A'),
    agent('B'),
    agent('A1', { parent: 'A' }),
    agent('A1a', { parent: 'A1' }),
    agent('orphan', { parent: 'gone' }),
  ]
  expect(agentTree(listed).map((node) => `${node.subagent.id}:${node.depth}`)).toEqual([
    'A:0',
    'A1:1',
    'A1a:2',
    'B:0',
    'orphan:0',
  ])
})

test('the folded line speaks of one waiting, else one at work, else the first', () => {
  const done = agent('a')
  const running = agent('b', { phase: 'running' })
  const waiting = agent('c', { phase: 'waiting' })
  expect(headOf([done, running, waiting])?.id).toBe('c')
  expect(headOf([done, running])?.id).toBe('b')
  expect(headOf([done])?.id).toBe('a')
  expect(headOf([])).toBeNull()
})

test('a row counts its steps and shows its report’s first line', () => {
  const items = [mine(tool('x'), 'L1'), mine(tool('y'), 'L1'), mine(text('t'), 'L1'), tool('z')]
  expect(stepCount(items, 'L1')).toBe(2)
  expect(reportLine('\n## Found it\n\nmore')).toBe('Found it')
  expect(reportLine(null)).toBeNull()
  expect(reportLine('  \n ')).toBeNull()
})
