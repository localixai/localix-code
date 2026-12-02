//! Subagents as the daemon marks them: a launch makes one, what it made goes to its own
//! transcript, a report and the background are kept, a nested one knows its parent.
import { expect, test } from 'bun:test'
import { createSubagents, parentOf, phaseOf, stepsOf, taskOf, trailOf, type Sub, type Subagents, type Subs } from './subagents'
import { sure } from '../test-page'

const MARK = 'ai.localix/subagent'

/** An update the chat routes, as the daemon sends it. */
type Update = Parameters<Subagents['route']>[0]
/** An update the chat hears of the sessions, its subagents' among them. */
type Heard = Parameters<Subagents['native']>[0]
/** A part of an update or a subagent, as a test gives only what it is about: the rest is what
 *  the code must do without. */
const partly = <T>(fields: object): T => fields as T

function made() {
  let subs: Subs = {}
  const model = createSubagents(() => subs, (next) => { subs = next })
  // The subagent of `id`, which the test made.
  const one = (id: string): Sub => sure(subs[id], `subagent ${id}`)
  return { model, subs: () => subs, one }
}
const marked = (update: object, marker: object): Update => partly({ ...update, _meta: { [MARK]: marker } })

test('a launch makes a subagent by its call, named, and the call stays the chat\'s step', () => {
  const { model, subs, one } = made()
  const launch = marked({ sessionUpdate: 'tool_call_update', toolCallId: 't1', rawInput: { description: 'Find the cart code' } },
    { launch: { name: 'Explore' }, background: true })
  expect(model.route(launch)).toBeNull()
  expect(one('t1')).toMatchObject({ id: 't1', name: 'Explore', background: true, parent: null, entries: [] })
  expect(taskOf(one('t1'), partly(launch))).toBe('Find the cart code')
})

test('what a subagent made goes to its own transcript, not the chat\'s', () => {
  const { model, subs, one } = made()
  model.route(marked({ toolCallId: 't1' }, { launch: { name: 'Explore' } }))
  const step = marked({ sessionUpdate: 'tool_call_update', toolCallId: 's1', kind: 'read', status: 'completed' }, { parent: 't1' })
  expect(model.route(step)).toBe('t1')
  model.transcriptOf('t1').tool(partly(step))
  model.transcriptOf('t1').stream('say', { type: 'text', text: 'Found it in cart.ts' })
  expect(one('t1').entries.map((entry) => entry.kind)).toEqual(['tool', 'say'])
  expect(stepsOf(one('t1'))).toBe(1)
})

test('a report is the marker\'s words', () => {
  const { model, subs, one } = made()
  model.route(marked({ toolCallId: 't1' }, { launch: {} }))
  model.route(marked({ toolCallId: 't1' }, { report: 'Shorter' }))
  expect(one('t1').report).toBe('Shorter')
})

test('a nested subagent knows the one above it, and the trail runs from the chat down', () => {
  const { model, subs, one } = made()
  model.route(marked({ toolCallId: 't1' }, { launch: { name: 'Plan' } }))
  expect(model.route(marked({ toolCallId: 't2' }, { launch: { name: 'Explore' }, parent: 't1' }))).toBe('t1')
  expect(one('t2').parent).toBe('t1')
  expect(trailOf(subs(), 't2').map((sub) => sub.name)).toEqual(['Plan', 'Explore'])
})

test('an update with no marker is the chat\'s and marks nothing', () => {
  const { model, subs, one } = made()
  expect(model.route(partly({ toolCallId: 'x' }))).toBeNull()
  expect(parentOf({ _meta: { other: 1 } })).toBeNull()
  expect(subs()).toEqual({})
})

test('a marked subagent\'s state follows its launching call', () => {
  expect(phaseOf(partly({}), partly({ status: 'completed' }), true)).toBe('done')
  expect(phaseOf(partly({}), partly({ status: 'failed' }), true)).toBe('failed')
  expect(phaseOf(partly({}), partly({ status: 'in_progress' }), true)).toBe('running')
  expect(phaseOf(partly({}), partly({ status: 'in_progress' }), false)).toBe('stopped')
})

// What localixd 0.1.2 sends a client that advertises `subagents` (recorded from a Claude session).
const started: Heard = { sessionUpdate: 'subagent_update', sessionId: 'a286', title: 'Say hi', description: 'general-purpose',
  capabilities: { cancel: {} }, state: { state: 'running', background: [] } }
const asked: Update = { sessionUpdate: 'session_message', messageId: 'm1', senderSessionId: 'main', recipientSessionId: 'a286',
  content: [{ type: 'text', text: 'Run `sleep 10`, then answer привет.' }] }
const answered: Update = { sessionUpdate: 'session_message', messageId: 'm2', senderSessionId: 'a286', recipientSessionId: 'main',
  content: [{ type: 'text', text: 'привет' }] }
const ended: Heard = { sessionUpdate: 'subagent_update', sessionId: 'a286', state: { state: 'idle', stopReason: 'end_turn', background: [] } }

test('a subagent the agent starts is made once, named, at work, and said to be new', () => {
  const { model, subs, one } = made()
  expect(model.native(started)).toEqual({ launched: 'a286' })
  expect(one('a286')).toMatchObject({ id: 'a286', name: 'Say hi', kind: 'general-purpose', state: 'running', entries: [] })
  // A terminal it left running is its own background work, not a sign it runs in the background.
  model.native({ ...started, state: { state: 'running', background: [{ type: 'terminal', terminalId: 't' }] } })
  expect(one('a286').background).toBe(false)
  expect(model.native({ ...started, title: undefined })).toEqual({ launched: null })
  expect(one('a286').name).toBe('Say hi')
})

test('what is sent to it is its task, what it sends back its report, both in its own transcript', () => {
  const { model, subs, one } = made()
  model.native(started)
  model.native(asked)
  model.native(answered)
  expect(one('a286').task).toBe('Run `sleep 10`, then answer привет.')
  expect(one('a286').report).toBe('привет')
  expect(one('a286').entries.map((entry) => [entry.kind, 'text' in entry ? entry.text : null])).toEqual([
    ['you', 'Run `sleep 10`, then answer привет.'], ['say', 'привет']])
})

test('its state follows its own updates: idle after its turn is done, cancelled is stopped', () => {
  const { model, subs, one } = made()
  model.native(started)
  model.native(ended)
  expect(phaseOf(one('a286'), undefined, true)).toBe('done')
  model.native({ ...ended, state: { state: 'idle', stopReason: 'cancelled' } })
  expect(phaseOf(one('a286'), undefined, true)).toBe('stopped')
  // It runs on after the chat's turn ended, as the daemon says.
  expect(phaseOf(partly({ state: 'running' }), undefined, false)).toBe('running')
})

test('a message between sessions that is no subagent\'s, and other updates, are not its', () => {
  const { model, subs, one } = made()
  expect(model.native(partly({ sessionUpdate: 'agent_message_chunk' }))).toBeNull()
  expect(model.native({ ...asked, recipientSessionId: 'other' })).toEqual({ launched: null })
  expect(subs()).toEqual({})
})

test('what the subagent\'s own session says goes to its transcript, a message heard twice once', () => {
  const { model, subs, one } = made()
  model.native(started)
  model.native(asked)
  // The daemon passes the subagent's own session on: the same message again, then its steps.
  model.own('a286', asked)
  model.own('a286', { sessionUpdate: 'tool_call_update', toolCallId: 's1', title: 'sleep 10', kind: 'execute', status: 'in_progress' })
  model.own('a286', { sessionUpdate: 'tool_call_update', toolCallId: 's1', status: 'completed' })
  model.own('a286', { sessionUpdate: 'agent_message_chunk', messageId: 'm3', content: { type: 'text', text: 'Done waiting.' } })
  model.own('a286', answered)
  model.native(answered)
  expect(one('a286').entries.map((entry) => entry.kind)).toEqual(['you', 'tool', 'say', 'say'])
  const step = sure(one('a286').entries[1], 'its step')
  expect(step.kind === 'tool' ? step.tool.status : null).toBe('completed')
  expect(stepsOf(one('a286'))).toBe(1)
  // Not a subagent the chat knows: nothing.
  expect(model.own('nobody', answered)).toBe(false)
})

test('it can be stopped only when it offers cancel, and an update that leaves capabilities out keeps that', () => {
  const { model, subs, one } = made()
  model.native(started)
  expect(one('a286').stoppable).toBe(true)
  model.native({ sessionUpdate: 'subagent_update', sessionId: 'a286', state: { state: 'running', background: [] } })
  expect(one('a286').stoppable).toBe(true)
  model.native({ sessionUpdate: 'subagent_update', sessionId: 'b1', title: 'Other', state: { state: 'running' } })
  expect(one('b1').stoppable).toBe(false)
})

test('the task a line shows is its first line, without code marks', () => {
  expect(taskOf(partly({ task: 'Run the bash command `sleep 30`, then reply.\nMore.' }), undefined)).toBe('Run the bash command sleep 30, then reply.')
})

test('a report its own last message already says is not written again', () => {
  const { model, one } = made()
  model.native(started)
  model.native(asked)
  model.own('a286', { sessionUpdate: 'agent_message_chunk', messageId: 'r1', content: { type: 'text', text: 'привет' } })
  model.native({ ...answered, content: [{ type: 'text', text: '<tools-used-before-summary>Bash</tools-used-before-summary>\n' }, { type: 'text', text: 'привет' }] })
  expect(one('a286').report).toContain('привет')
  expect(one('a286').entries.flatMap((entry) => entry.kind === 'say' ? [entry.text] : [])).toEqual(['привет'])
})
