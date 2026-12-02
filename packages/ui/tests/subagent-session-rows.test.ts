/**
 * A subagent that runs as its own session has no launching call among its owner's items: its
 * card stands where its first own item is, in the chat or in its parent's layer, and the rest of
 * its items stay its own.
 */
import { expect, test } from 'bun:test'

import type { Item, SubagentView } from '@localix-code/contracts'

import { toRows } from '../src/lib/rows.ts'
import { ownItems, reportOf } from '../src/lib/subagents.ts'
import { text, tool } from './support/items.ts'

const of = <T extends Item>(item: T, subagent: string | null): T => ({ ...item, subagent })

function agent(id: string, parent: string | null): SubagentView {
  return {
    id,
    name: 'general-purpose',
    title: id,
    phase: 'running',
    background: false,
    parent,
    startedAt: 1,
    endedAt: null,
    report: null,
    stop: 'session',
  }
}

const ITEMS: Item[] = [
  of(text('a1', 'asking'), null),
  of(text('c-task', 'the task'), 'child'),
  of(tool('c-read'), 'child'),
  of(text('g-task', 'deeper'), 'grand'),
  of(text('a2', 'done'), null),
]
const ALL = [agent('child', null), agent('grand', 'child')]

test("the chat shows a session subagent's card where its first item is, and none of its items", () => {
  const { items, anchors } = ownItems(ITEMS, ALL, null)
  const rows = toRows(items, new Set(), anchors)
  expect(rows.map((row) => row.kind)).toEqual(['item', 'subagent', 'item'])
  expect(rows[1]).toMatchObject({ kind: 'subagent', subagent: 'child' })
})

test("a nested one's card stands in its parent's layer", () => {
  const { items, anchors } = ownItems(ITEMS, ALL, 'child')
  const rows = toRows(items, new Set(), anchors)
  expect(rows.map((row) => row.kind)).toEqual(['item', 'chain', 'subagent'])
})

test('a subagent launched by a call keeps its card on that call', () => {
  const launched = [{ ...agent('L1', null), stop: 'call' as const }]
  const items = [of(tool('L1'), null), of(text('x', 'step'), 'L1')]
  const own = ownItems(items, launched, null)
  expect(own.items.map((item) => item.id as string)).toEqual(['L1'])
  expect(own.anchors.size).toBe(0)
})

test("a report its subagent's last message already says is not drawn again", () => {
  const said = 'The command succeeded. It ran with no output.'
  const report = `<tools-used-before-summary>Bash</tools-used-before-summary>\n\n${said}`
  const items = [of(tool('c-run'), 'child'), of(text('c-said', said), 'child')]
  expect(reportOf(items, { ...agent('child', null), report })).toBeNull()
  // Its last message was something else: the report is drawn.
  const other = [of(text('c-said', 'Running it now.'), 'child'), of(tool('c-run'), 'child')]
  expect(reportOf(other, { ...agent('child', null), report })).toBe(report)
  expect(reportOf(items, agent('child', null))).toBeNull()
})
