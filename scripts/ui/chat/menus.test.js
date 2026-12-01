//! The model's menu and the chats' menu as the window's menus show them: what is in them, in
//! which order, what is checked or off, and what a pick asks of the chat.
import { expect, test } from 'bun:test'
import { modelMenu, movingTo } from './model-menu'
import { historyMenu } from './history'
import { listed } from './protocol'

const claude = { group: 'claude', name: 'Claude Code', options: [
  { value: 'default', name: 'Default (recommended)' }, { value: 'opus', name: 'Opus 5.5' }, { value: 'sonnet', name: 'Sonnet 5.5' },
] }
const codex = { group: 'codex', name: 'Codex', options: [{ value: 'gpt', name: 'GPT' }] }
const gemini = { group: 'gemini', name: 'Gemini', options: [{ value: 'gemini', name: 'Gemini' }] }
const model = { id: 'model', category: 'model', currentValue: 'opus', options: [claude, codex, gemini] }
const effort = { id: 'effort', name: 'Effort', category: 'thought_level', currentValue: 'high', options: [
  { value: 'max', name: 'Max' }, { value: 'high', name: 'High' }, { value: 'low', name: 'Low' },
] }
const fast = { id: 'fast', name: 'Fast Mode', currentValue: false }
const agent = { id: 'agent', name: 'Agent', currentValue: 'default', options: [
  { value: 'default', name: 'Default' }, { value: 'plan', name: 'Planner' },
] }

function menu(more = {}) {
  const chosen = []
  const entries = modelMenu({ model, settings: [effort, fast, agent], effort, harnesses: [], canSwitch: true,
    configuring: false, choose: (id, value) => chosen.push([id, value]), ...more })
  return { entries, chosen }
}
const labels = (entries) => entries.map((e) => e.head ? `# ${e.head}` : e.line ? '—' : e.items ? `${e.label} >` : e.label)

test('the agents come first, each opening its models, the one in use checked; then the reasoning and the settings', () => {
  const { entries } = menu()
  expect(labels(entries)).toEqual([
    'Claude Code >', 'Codex >', 'Gemini', '—',
    'Effort: High >', '—',
    'Fast Mode', 'Agent: Default >',
  ])
  const at = (label) => entries.find((e) => e.label === label)
  expect(entries.filter((e) => e.marked).map((e) => e.label)).toEqual(['Claude Code'])
  expect(labels(at('Claude Code').items)).toEqual(['Default (recommended)', 'Opus 5.5', 'Sonnet 5.5'])
  expect(at('Claude Code').items.filter((e) => e.marked).map((e) => e.label)).toEqual(['Opus 5.5'])
  // The reasoning least first, whatever order the agent listed it in.
  expect(labels(at('Effort: High').items)).toEqual(['Low', 'High', 'Max'])
})

test('a pick asks the chat for that value at once; the value in use asks nothing', () => {
  const { entries, chosen } = menu()
  const at = (label) => entries.find((e) => e.label === label)
  const models = at('Claude Code').items
  models.find((e) => e.label === 'Sonnet 5.5').run()
  models.find((e) => e.label === 'Opus 5.5').run()
  at('Effort: High').items.find((e) => e.label === 'Low').run()
  at('Fast Mode').run()
  at('Agent: Default').items[1].run()
  at('Codex').items[0].run()
  at('Gemini').run()
  expect(chosen).toEqual([['model', 'sonnet'], ['effort', 'low'], ['fast', true], ['agent', 'plan'],
    ['model', 'gpt'], ['model', 'gemini']])
})

test('once the chat has begun the other agents are for a new chat, and off; its own agent stays', () => {
  const { entries } = menu({ canSwitch: false })
  const at = (label) => entries.find((e) => e.label === label)
  expect(at('Codex').items[0]).toEqual({ head: 'In a New Chat' })
  expect(at('Codex').items.slice(1).every((item) => item.off)).toBe(true)
  expect(at('Gemini').off).toBe(true)
  expect(at('Claude Code').items.every((item) => !item.off)).toBe(true)
})

test('an agent localixd cannot run now is off, and nothing is picked while a change is on its way', () => {
  expect(menu({ harnesses: [{ id: 'gemini', state: 'missing' }] }).entries.find((e) => e.label === 'Gemini').off).toBe(true)
  const { entries } = menu({ configuring: true })
  const leaves = (list) => list.flatMap((e) => e.items ? leaves(e.items) : e.run ? [e] : [])
  expect(leaves(entries).every((e) => e.off)).toBe(true)
})

test('while the chat moves to another agent, the menu says so and checks the agent picked', () => {
  const { entries } = menu({ configuring: true, pending: { configId: 'model', value: 'gemini' } })
  expect(entries[0]).toEqual({ head: 'Switching to Gemini…' })
  expect(entries.filter((e) => e.marked).map((e) => e.label)).toEqual(['Gemini'])
  const leaves = (list) => list.flatMap((e) => e.items ? leaves(e.items) : e.run ? [e] : [])
  expect(leaves(entries).every((e) => e.off)).toBe(true)
  // A model of the same agent, or a setting, on its way: checked at once, and no head.
  const same = menu({ configuring: true, pending: { configId: 'model', value: 'sonnet' } }).entries
  expect(same[0].head).toBeUndefined()
  expect(same.find((e) => e.label === 'Claude Code').items.filter((e) => e.marked).map((e) => e.label))
    .toEqual(['Sonnet 5.5'])
  const fastOn = menu({ configuring: true, pending: { configId: 'fast', value: true } }).entries
  expect(fastOn.find((e) => e.label === 'Fast Mode').marked).toBe(true)
})

test('the agent a pick moves the chat to, by name; none for a pick within the agent in use', () => {
  const options = [model, effort]
  expect(movingTo(options, 'model', 'gemini')).toBe('Gemini')
  expect(movingTo(options, 'model', 'gpt')).toBe('Codex')
  expect(movingTo(options, 'model', 'sonnet')).toBeNull()
  expect(movingTo(options, 'effort', 'low')).toBeNull()
})

test('an agent that offers no model has its settings alone; models with no agent are one submenu', () => {
  expect(labels(menu({ model: null }).entries)).toEqual(['Effort: High >', '—', 'Fast Mode', 'Agent: Default >'])
  const plain = { id: 'model', currentValue: 'b', options: [{ value: 'a', name: 'A' }, { value: 'b', name: 'B' }] }
  const only = menu({ model: plain, settings: [], effort: null }).entries
  expect(labels(only)).toEqual(['Model: B >'])
  expect(only[0].items.map((e) => [e.label, e.marked])).toEqual([['A', false], ['B', true]])
})

test('a long list of models from several providers is a submenu a provider, named without it', () => {
  const names = [...Array(8)].map((_, i) => `Google/Gemini ${i}`).concat([...Array(6)].map((_, i) => `OpenCode/Free ${i}`))
  const many = { group: 'opencode', name: 'OpenCode', options: names.map((name) => ({ value: name, name })) }
  const opencode = { ...model, currentValue: 'Google/Gemini 3', options: [many] }
  const models = menu({ model: opencode, settings: [], effort: null }).entries[0].items
  expect(labels(models)).toEqual(['Google >', 'OpenCode >'])
  expect(models[0].items[3]).toMatchObject({ label: 'Gemini 3', marked: true })
  expect(models[1].items).toHaveLength(6)
  // A short list keeps its names whole.
  const few = { ...opencode, options: [{ ...many, options: many.options.slice(6, 10) }] }
  expect(labels(menu({ model: few, settings: [], effort: null }).entries[0].items))
    .toEqual(['Google/Gemini 6', 'Google/Gemini 7', 'OpenCode/Free 0', 'OpenCode/Free 1'])
})

test('the chats: newest first, the one shown checked, a working one says so, a fresh one left out', () => {
  const opened = []
  // As the chat keeps them: localixd's listed sessions read by the protocol layer (`listed`).
  const sessions = [
    { sessionId: 'new', cwd: '/p', title: '' },
    { sessionId: 'a', cwd: '/p', title: 'Fix the login', updatedAt: new Date().toISOString(), _meta: {
      'ai.localix/harness': { id: 'claude', name: 'Claude Code' }, 'ai.localix/turn': { state: 'running' } } },
    { sessionId: 'b', cwd: '/p', title: 'x'.repeat(80), _meta: { 'ai.localix/harness': { id: 'codex', name: 'Codex' } } },
  ].map(listed)
  const entries = historyMenu({ sessions, session: 'new', unsent: true }, (id) => opened.push(id))
  expect(entries.map((e) => e.label)).toEqual(['Fix the login', `${'x'.repeat(59)}…`])
  expect(entries[0].detail).toBe('Claude Code · Working')
  expect(entries[1].detail).toBe('Codex')
  entries[1].run()
  expect(opened).toEqual(['b'])
  const shown = historyMenu({ sessions, session: 'a', unsent: false }, (id) => opened.push(id))
  expect(shown.find((e) => e.marked)?.label).toBe('Fix the login')
  shown.find((e) => e.marked).run()
  expect(opened).toEqual(['b'])
  expect(historyMenu({ sessions: [], session: null, unsent: false }, () => {})).toEqual([{ label: 'No History', off: true }])
})
