//! Runs of tool calls keep their first call's identity and do not cross a visible reply.
import { expect, test } from 'bun:test'
import { groupActivity, isChain, toolState, type Call, type Grouped, type Group } from './activity'
import type { Entry, Tool } from './transcript'
import { sure } from '../test-page'

const tool = (id: number, status = 'pending') => ({ id, kind: 'tool', tool: { id, status } })
/** The chain at `at` of `groups`; the test fails where there is none. */
function chainAt<E extends Grouped>(groups: readonly Group<E>[], at: number) {
  const group = sure(groups[at], `group ${at}`)
  if (!isChain(group)) throw new Error(`group ${at} is no chain`)
  return group
}
/** A call as a test gives it: what its face reads, and whatever else it says. */
const call = <T extends Call>(fields: T): T => fields
const thought = { id: 1, kind: 'think', text: 'Check the file first' }
const reply = { id: 5, kind: 'say', text: 'Here is the result.' }

test('thoughts bridge calls, a plan or visible text separates chains, and a chain keeps its key', () => {
  const first = groupActivity([thought, tool(2)])
  const plan = { id: 6, kind: 'plan', entries: [] }
  const next = groupActivity([thought, tool(2, 'completed'), { ...thought, id: 3 }, tool(4), reply, plan, tool(7)])
  expect(sure(first[0], 'the first group').id).toBe(sure(next[0], 'the next group').id)
  expect(next.map((item) => [item.kind, item.id])).toEqual([
    ['chain', 2], ['say', 5], ['plan', 6], ['chain', 7],
  ])
  expect(chainAt(next, 0).steps.map((step) => step.id)).toEqual([1, 2, 3, 4])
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
  expect(chainAt(grown, 0).steps.map((step) => step.id)).toEqual([2, 3, 4, 8])
})

test('a call on a file names that file for its row, a command or a pattern names none', async () => {
  const { callFace, chainFace } = await import('./activity')
  const read: Tool = { id: '1', started: 0, kind: 'read', status: 'completed', rawInput: { file_path: '/p/src/app.ts' } }
  expect(callFace(read).file).toBe('/p/src/app.ts')
  expect(callFace(call({ id: 2, kind: 'execute', rawInput: { command: 'ls src' } })).file).toBeNull()
  expect(callFace(call({ id: 3, kind: 'search', rawInput: { pattern: 'cart', path: '/p' } })).file).toBeNull()
  expect(chainFace([{ id: 1, kind: 'tool', tool: read }], false, false, new Set()).file).toBe('/p/src/app.ts')
})

test('a picture a tool gave is drawn from its data, of an image type alone', async () => {
  const { pictureOf } = await import('./tool-content')
  expect(pictureOf({ type: 'content', content: { type: 'image', data: 'AAAA', mimeType: 'image/jpeg' } }))
    .toEqual({ src: 'data:image/jpeg;base64,AAAA', uri: null })
  expect(pictureOf({ type: 'image', data: 'AAAA', mimeType: 'text/html' })?.src).toBe('data:image/png;base64,AAAA')
  expect(pictureOf({ type: 'image', data: '' })).toBeNull()
  expect(pictureOf({ type: 'content', content: { type: 'text', text: 'x' } })).toBeNull()
})

test('a chain at work counts its finished steps; settled, it names how many failed', async () => {
  const { chainFace } = await import('./activity')
  const step = (id: string, status: string, kind = 'read'): Entry =>
    ({ id, kind: 'tool', tool: { id, started: 0, kind, status, title: 'Read', rawInput: { file_path: `/p/${id}.ts` } } })
  const live = chainFace([step('a', 'completed'), step('b', 'completed'), step('c', 'in_progress')], true, true, new Set())
  expect(live.progress).toBe('2/3')
  const settled = chainFace([step('a', 'completed'), step('b', 'failed'), step('c', 'completed', 'execute')], false, false, new Set())
  expect(settled.progress).toBe(null)
  expect(settled.failed).toBe(1)
  expect(settled.state).toBe('failed')
  // A chain of one step counts nothing.
  expect(chainFace([step('a', 'in_progress')], true, true, new Set()).progress).toBe(null)
})

test('a settled chain is one sentence: Read 2 files, ran 1 command', async () => {
  const { summaryOf } = await import('./activity')
  expect(summaryOf([{ kind: 'read' }, { kind: 'read' }, { kind: 'execute' }])).toBe('Read 2 files, ran 1 command')
})

test('a row says the call\'s own words unless they repeat its subject, then its verb', async () => {
  const { callFace } = await import('./activity')
  const read = { kind: 'read', title: 'Read src/b.ts', locations: [{ path: '/w/src/b.ts' }] }
  expect(callFace(read)).toMatchObject({ title: 'Read', file: '/w/src/b.ts' })
  const run = { kind: 'execute', title: 'ls -la', rawInput: { command: 'ls -la', description: 'List files' } }
  // A command's own words, when the agent gave them, are its title; its line follows.
  expect(callFace(run)).toMatchObject({ title: 'List files', subject: 'ls -la', file: null })
  expect(callFace({ kind: 'execute', title: 'ls -la', rawInput: { command: 'ls -la' } }).title).toBe('Run')
  // The agent's placeholder before the command is known says nothing.
  expect(callFace({ kind: 'execute', title: 'Terminal', rawInput: {} }).title).toBe('Run')
  expect(callFace({ kind: 'search', title: 'Find tests', rawInput: { pattern: '*.test.js' } }).title).toBe('Find tests')
})

test('every call that holds anything opens: a command, a result, a place, or what it was asked', async () => {
  const { hasToolBody } = await import('./tool-content')
  expect(hasToolBody({ kind: 'execute', rawInput: { command: 'sleep 5' }, status: 'completed' })).toBe(true)
  expect(hasToolBody({ kind: 'search', rawInput: { pattern: 'cart' } })).toBe(true)
  expect(hasToolBody({ kind: 'read', rawInput: { file_path: '/a' } })).toBe(false)
  expect(hasToolBody({ kind: 'execute', rawInput: {}, content: [{ type: 'terminal', terminalId: 't' }] })).toBe(true)
  expect(hasToolBody({ kind: 'execute', rawInput: {} })).toBe(false)
})

test('a terminal keeps its command, its decoded output and how it ended, and tells only of changes', async () => {
  const { createTerminals } = await import('./terminals')
  const terminals = createTerminals()
  let told = 0
  terminals.subscribe(() => told++)
  const data = (text: string) => Buffer.from(text).toString('base64')
  terminals.apply({ sessionUpdate: 'terminal_update', terminalId: 't', command: 'ls' })
  terminals.apply({ sessionUpdate: 'terminal_update', terminalId: 't', output: { data: data('a.txt\n') } })
  terminals.apply({ sessionUpdate: 'terminal_output_chunk', terminalId: 't', data: data('привет\n') })
  terminals.apply({ sessionUpdate: 'terminal_update', terminalId: 't', exitStatus: { exitCode: 2 } })
  // An update that names no terminal, as the wire may bring one.
  terminals.apply(JSON.parse('{"sessionUpdate":"terminal_update"}'))
  expect(terminals.get('t')).toEqual({ command: 'ls', cwd: null, output: 'a.txt\nпривет\n', exit: { code: 2, signal: null } })
  expect(told).toBe(4)
})
