//! What runs in the background of a session, as the rows over the composer list it.
import { expect, test } from 'bun:test'
import { keepState, workOf } from './background'

const tool = (id, title, rawInput = {}, status = 'completed') =>
  ({ id: `e-${id}`, kind: 'tool', tool: { id, title, rawInput, status } })

test('a state is the latest snapshot of a session, and anything else is no state', () => {
  const states = keepState({}, { sessionId: 's', state: 'idle', background: [{ type: 'terminal', terminalId: 't' }] })
  expect(states.s.background).toEqual([{ type: 'terminal', terminalId: 't' }])
  expect(keepState(states, { sessionId: 's', state: 'idle', background: [] }).s.background).toEqual([])
  expect(keepState(states, { state: 'idle' })).toBe(states)
  // No list is no word on it: what was known stays.
  expect(keepState(states, { sessionId: 's', state: 'running' }).s.background).toEqual([{ type: 'terminal', terminalId: 't' }])
  expect(keepState({}, { sessionId: 'n', state: 'idle' }).n.background).toEqual([])
})

test('a background command and a watch of the session are rows named as their calls are', () => {
  const entries = [tool('t1', 'Run dev server', { command: 'bun run dev' }), tool('w1', 'Monitor CI', {}, 'in_progress')]
  const states = keepState({}, { sessionId: 's', state: 'idle', background: [
    { type: 'terminal', terminalId: 't1' }, { type: 'tool_call', toolCallId: 'w1' }, { type: '_custom' }] })
  const rows = workOf({ session: 's', states, subs: {}, launches: new Map(), entries, busy: false })
  expect(rows[0]).toMatchObject({ detail: 'bun run dev', detailCode: true, code: false })
  expect(rows.map((row) => [row.kind, row.label, row.chain])).toEqual([
    ['command', 'Run dev server', 'e-t1'], ['watch', 'Monitor CI', 'e-t1'], ['other', 'Background work', null]])
})

test('a subagent at work is a row, and one done whose own command runs on stays one', () => {
  const subs = {
    a: { id: 'a', name: 'Explore', state: 'running', task: 'Look around', entries: [] },
    b: { id: 'b', name: 'Wait 25s', state: 'done', task: 'Wait', stoppable: true,
      work: [{ type: 'terminal', terminalId: 'x' }], entries: [tool('x', 'sleep 25', { command: 'sleep 25' })] },
    c: { id: 'c', name: 'Old', state: 'done', entries: [] },
  }
  const rows = workOf({ session: 's', states: {}, subs, launches: new Map(), entries: [], busy: false })
  expect(rows.map((row) => [row.kind, row.label, row.detail, row.meta, row.sub])).toEqual([
    ['subagent', 'Explore', 'Look around', '', 'a'], ['subagent', 'Wait 25s', 'Wait', '1 command', 'b']])
})

test('a subagent the session lists is one row however it is told', () => {
  const subs = { a: { id: 'a', name: 'Explore', state: 'running', entries: [] } }
  const states = keepState({}, { sessionId: 's', state: 'idle', background: [
    { type: 'subagent', sessionId: 'a' }, { type: 'subagent', sessionId: 'z' }] })
  const rows = workOf({ session: 's', states, subs, launches: new Map(), entries: [], busy: false })
  expect(rows.map((row) => [row.kind, row.label])).toEqual([['subagent', 'Explore'], ['subagent', 'Subagent']])
})
