/**
 * Subagents and background work in words: the main transcript and a subagent's own items, where
 * a nested subagent stands, phase marks, what is at work, the step one is on, stepping through
 * them, and each background row's stop and the folded strip's words.
 */
import { expect, test } from 'bun:test'

import type { BackgroundWork, Item, SessionId, SubagentView } from '@localix-acp/contracts'
import { sessionId } from '@localix-acp/contracts'

import {
  backgroundText,
  currentStep,
  itemsOf,
  liveText,
  mainItems,
  neighbour,
  PHASES,
  stopWork,
  subagentName,
  subagentPath,
  subagentTime,
} from '../src/lib/subagents.ts'
import { text, tool } from './support/items.ts'

const SESSION = sessionId('s1') as SessionId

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
    ...fields,
  }
}

const mine = (item: Item, subagent: string): Item => ({ ...item, subagent })

test('the chat keeps its own items; a subagent reads only its own', () => {
  const items = [text('a'), mine(tool('x'), 'L1'), mine(tool('y'), 'L2'), text('b')]
  expect(mainItems(items).map((item) => String(item.id))).toEqual(['a', 'b'])
  expect(itemsOf(items, 'L1').map((item) => String(item.id))).toEqual(['x'])
})

test('a nested subagent stands under the ones that launched it', () => {
  const all = [agent('L1'), agent('L2', { parent: 'L1' }), agent('L3', { parent: 'L2' })]
  expect(subagentPath(all, 'L3').map((one) => one.id)).toEqual(['L1', 'L2', 'L3'])
  expect(subagentPath(all, 'gone')).toEqual([])
  const loop = [agent('A', { parent: 'B' }), agent('B', { parent: 'A' })]
  expect(subagentPath(loop, 'A').map((one) => one.id)).toEqual(['B', 'A'])
})

test('phases mark what is at work, and a name falls back to the title', () => {
  expect(PHASES.running.live && !PHASES.running.waits).toBe(true)
  expect(PHASES.waiting.waits).toBe(true)
  expect([PHASES.done.live, PHASES.failed.live, PHASES.stopped.live]).toEqual([false, false, false])
  expect(subagentName(agent('x', { name: null, title: 'Explore the repo' }))).toBe(
    'Explore the repo',
  )
})

test('time counts while it works and stops at its end', () => {
  expect(subagentTime(agent('a', { phase: 'running', endedAt: null }), 66_000)).toBe('1m 05s')
  expect(subagentTime(agent('a'), 99_000)).toBe('12s')
  expect(subagentTime(agent('a', { startedAt: null }), 99_000)).toBe('')
})

test('the step it is on is its latest call at work, else its latest', () => {
  const items = [
    mine(tool('r', { title: 'Read a.ts', endedAt: 5 }), 'L1'),
    mine(tool('g', { title: 'Search TODO', endedAt: null }), 'L1'),
    mine(tool('e', { title: 'Edit b.ts', endedAt: 9 }), 'L1'),
  ]
  expect(currentStep(items, 'L1')).toBe('Search TODO')
  expect(currentStep(items.slice(0, 1), 'L1')).toBe('Read a.ts')
  expect(currentStep(items, 'L2')).toBeNull()
})

test('what is at work says how many run and wait', () => {
  const all = [
    agent('a', { phase: 'running' }),
    agent('b', { phase: 'running' }),
    agent('c', { phase: 'waiting' }),
    agent('d'),
  ]
  expect(liveText(all)).toBe('2 subagents running · 1 waiting')
  expect(liveText([agent('a', { phase: 'running' })])).toBe('1 subagent running')
  expect(liveText([agent('d')])).toBe('')
  expect(neighbour(all, 'b', 1)).toBe('c')
  expect(neighbour(all, 'a', -1)).toBeNull()
})

function work(fields: Partial<BackgroundWork>): BackgroundWork {
  return {
    kind: 'terminal',
    id: 't1',
    tool: 'call-1',
    title: 'bun run dev',
    lastLine: 'ready on :5199',
    stoppable: true,
    startedAt: 0,
    ...fields,
  }
}

test('background work stops by its kind, only where the harness lets it', () => {
  expect(stopWork(work({}), SESSION)).toEqual({
    type: 'terminal.cancel',
    session: SESSION,
    terminal: 't1',
  })
  expect(stopWork(work({ kind: 'tool', id: 'w', tool: 'call-2' }), SESSION)).toMatchObject({
    type: 'tool.cancel',
    tool: 'call-2',
  })
  expect(stopWork(work({ kind: 'tool', id: 'w', tool: null }), SESSION)).toMatchObject({
    tool: 'w',
  })
  expect(stopWork(work({ stoppable: false }), SESSION)).toBeNull()
  expect(backgroundText(3)).toBe('3 running in background')
})
