//! Runs of tool calls keep their first call's identity and do not cross a visible reply.
import { expect, test } from 'bun:test'
import { groupActivity, toolState } from './activity'

const tool = (id, status = 'pending') => ({ id, kind: 'tool', tool: { id, status } })
const thought = { id: 1, kind: 'think', text: 'Check the file first' }
const reply = { id: 5, kind: 'say', text: 'Here is the result.' }

test('thoughts bridge calls, a plan or visible text separates chains, and a chain keeps its key', () => {
  const first = groupActivity([thought, tool(2)])
  const plan = { id: 6, kind: 'plan', entries: [] }
  const next = groupActivity([thought, tool(2, 'completed'), { ...thought, id: 3 }, tool(4), reply, plan, tool(7)])
  expect(first[0].id).toBe(next[0].id)
  expect(next.map((item) => [item.kind, item.id])).toEqual([
    ['chain', 2], ['say', 5], ['plan', 6], ['chain', 7],
  ])
  expect(next[0].steps.map((step) => step.id)).toEqual([1, 2, 3, 4])
  expect(groupActivity([thought])).toEqual([thought])
})

test('an incomplete call is stopped in a settled turn, or waiting on its own approval', () => {
  expect(toolState(tool(2).tool, false, false)).toBe('stopped')
  expect(toolState(tool(2).tool, true, true)).toBe('waiting')
  expect(toolState(tool(2).tool, true, false)).toBe('working')
  expect(toolState(tool(2, 'completed').tool, false, false)).toBe('done')
})

test('a chain whose steps did not change is the same object, so it is not drawn again', () => {
  const steps = [tool(2, 'completed'), { ...thought, id: 3 }, tool(4)]
  const first = groupActivity([...steps, reply])
  const streamed = groupActivity([...steps, { ...reply, text: 'Here is the result, and more.' }], first)
  expect(streamed[0]).toBe(first[0])
  const grown = groupActivity([...steps, tool(8)], streamed)
  expect(grown[0]).not.toBe(first[0])
  expect(grown[0].steps.map((step) => step.id)).toEqual([2, 3, 4, 8])
})
