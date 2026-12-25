/**
 * The new chat's options: asked of the daemon (`session/options`) once it is ready and a folder
 * is open; a model of another harness asks again for that harness and keeps the model; a new
 * session starts in the draft's harness with its values; the commands it says come with them;
 * a refusal leaves an empty draft.
 */
import { describe, expect, test } from 'bun:test'

import { harnessId, sessionId } from '@localix-code/contracts'

import { Driver, must, plain, SID } from './support/driver.ts'
import { initResult, NEW_RESULT } from './support/fixtures.ts'

const group = (id: string, values: readonly string[]) => ({
  groupId: id,
  name: id,
  options: values.map((value) => ({ name: value, value })),
  _meta: { 'ai.localix/harness': { id, name: id } },
})

function optionsFor(harness: string, model: string, extra: readonly object[]) {
  return {
    configOptions: [
      {
        type: 'select',
        configId: 'model',
        category: 'model',
        name: 'Model',
        currentValue: model,
        options: [
          group('claude-acp', ['claude-acp/fast', 'claude-acp/smart']),
          group('codex-acp', ['codex-acp/default', 'codex-acp/high']),
        ],
      },
      ...extra,
    ],
    _meta: { 'ai.localix/harness': { id: harness, name: harness } },
  }
}

const FAST = { type: 'boolean', configId: 'fast', name: 'Fast', currentValue: false }
const MODE = {
  type: 'select',
  configId: 'mode',
  category: 'mode',
  name: 'Mode',
  currentValue: 'ask',
  options: [
    { name: 'Ask', value: 'ask' },
    { name: 'Code', value: 'code' },
  ],
}

function drafted(): Driver {
  const driver = new Driver().ready()
  driver.event({
    kind: 'workspace',
    workspace: {
      folders: [{ name: 'w', path: '/w' }],
      problems: { errors: 0, warnings: 0 },
      changes: 0,
      git: null,
      gitKnown: true,
    },
  })
  return driver
}

const values = (driver: Driver) =>
  Object.fromEntries(driver.view.draft.options.map((option) => [option.id, option.value]))

const COMMANDS = [
  {
    type: 'command',
    name: 'review',
    description: 'Review the changes',
    input: { type: 'text', hint: 'what to look at' },
  },
  { type: 'command', name: 'compact', description: 'Compact the chat' },
]

describe('the new chat’s options', () => {
  test('asked once the daemon is ready and a folder is open, loading around the call', () => {
    const driver = drafted()
    expect(driver.last('session/options')?.params).toEqual({ cwd: '/w' })
    expect(driver.view.draft.loading).toBe(true)
    driver.answer('session/options', optionsFor('claude-acp', 'claude-acp/fast', [MODE]))
    expect(driver.view.draft).toMatchObject({ harness: 'claude-acp', loading: false })
    expect(values(driver)).toEqual({ model: 'claude-acp/fast', mode: 'ask' })
  })

  test('the commands the daemon says come with the options, and go when it says none', () => {
    const driver = drafted()
    driver.answer('session/options', {
      ...optionsFor('claude-acp', 'claude-acp/fast', []),
      availableCommands: COMMANDS,
    })
    expect(driver.view.draft.commands.map((command) => command.name)).toEqual(['review', 'compact'])
    expect(driver.view.draft.commands[0]?.hint).toBe('what to look at')
    driver.intent({ type: 'draft.option', option: 'model', value: 'codex-acp/default' })
    driver.answer('session/options', optionsFor('codex-acp', 'codex-acp/default', []))
    expect(driver.view.draft.commands).toEqual([])
  })

  test('a model of another harness asks for that harness and keeps the model', () => {
    const driver = drafted()
    driver.answer('session/options', optionsFor('claude-acp', 'claude-acp/fast', [MODE, FAST]))
    driver.intent({ type: 'draft.option', option: 'fast', value: true })
    driver.intent({ type: 'draft.option', option: 'model', value: 'codex-acp/high' })
    expect(driver.count('session/options')).toBe(2)
    expect(driver.last('session/options')?.params).toEqual({
      cwd: '/w',
      _meta: { 'ai.localix/harness': { id: 'codex-acp' } },
    })
    driver.answer('session/options', optionsFor('codex-acp', 'codex-acp/default', [FAST]))
    expect(plain(driver.view.draft.harness)).toBe('codex-acp')
    expect(values(driver)).toEqual({ model: 'codex-acp/high', fast: true })
  })

  test('a model of the same harness is set locally and asks nothing', () => {
    const driver = drafted()
    driver.answer('session/options', optionsFor('claude-acp', 'claude-acp/fast', []))
    driver.intent({ type: 'draft.option', option: 'model', value: 'claude-acp/smart' })
    expect(driver.count('session/options')).toBe(1)
    expect(values(driver)).toEqual({ model: 'claude-acp/smart' })
  })

  test('a new session starts in the draft’s harness with its values', () => {
    const driver = drafted()
    driver.answer('session/options', optionsFor('claude-acp', 'claude-acp/fast', [MODE, FAST]))
    driver.intent({ type: 'draft.option', option: 'mode', value: 'code' })
    driver.intent({ type: 'session.new', harness: null, cwd: null, prompt: null, model: null })
    expect(driver.last('session/new')?.params).toEqual({
      cwd: '/w',
      mcpServers: [],
      configOptions: [
        { configId: 'model', type: 'id', value: 'claude-acp/fast' },
        { configId: 'mode', type: 'id', value: 'code' },
        { configId: 'fast', type: 'boolean', value: false },
      ],
      _meta: { 'ai.localix/harness': { id: 'claude-acp' } },
    })
  })

  test('a refusal leaves an empty draft, not loading', () => {
    const driver = drafted()
    driver.fail('session/options', -32603, 'Internal error', { harness: 'claude-acp' })
    expect(driver.view.draft).toEqual({ harness: null, options: [], commands: [], loading: false })
    expect(
      driver.of('log').some((effect) => 'text' in effect && effect.text.includes('options')),
    ).toBe(true)
  })

  test('a reconnect asks again', () => {
    const driver = drafted()
    driver.event({ kind: 'exited', code: 1, signal: null, stderr: '' })
    driver.event({ kind: 'due' })
    driver.event({ kind: 'spawned' })
    driver.answer('initialize', initResult())
    expect(driver.count('session/options')).toBe(2)
  })
})

describe('the agent chosen for a new chat', () => {
  test('the agent just signed in to is the new chat’s, asked for what it starts with itself', () => {
    const driver = drafted()
    driver.answer('session/options', optionsFor('claude-acp', 'claude-acp/fast', [MODE]))
    driver.intent({ type: 'draft.option', option: 'model', value: 'claude-acp/smart' })
    driver.intent({ type: 'draft.agent', id: must(harnessId('codex-acp')) })
    expect(driver.last('session/options')?.params).toEqual({
      cwd: '/w',
      _meta: { 'ai.localix/harness': { id: 'codex-acp' } },
    })
    driver.answer('session/options', optionsFor('codex-acp', 'codex-acp/default', []))
    expect(plain(driver.view.draft.harness)).toBe('codex-acp')
    expect(values(driver)).toEqual({ model: 'codex-acp/default' })
  })
})

describe('the folder a new chat drafts in', () => {
  test("a page drafting in another of the workspace's folders gets that folder's options", () => {
    // A host with several projects shows each page its own folder: the options a new chat there
    // starts with are that folder's (a project can set its own model).
    const driver = new Driver().ready()
    driver.event({
      kind: 'workspace',
      workspace: {
        folders: [
          { name: 'w', path: '/w' },
          { name: 'p', path: '/p' },
        ],
        problems: { errors: 0, warnings: 0 },
        changes: 0,
        git: null,
        gitKnown: true,
      },
    })
    driver.intent({ type: 'draft.folder', cwd: '/p' })
    expect(driver.last('session/options')?.params).toEqual({ cwd: '/p' })
  })

  test('a new chat shown again takes the models the agent offers by then', () => {
    // The options read at the connection may be hours old: a model added since must be there the
    // next time a new chat is shown, with what is known drawn until the answer comes.
    const driver = drafted()
    driver.answer('session/options', optionsFor('claude-acp', 'claude-acp/fast', []))
    driver.intent({ type: 'draft.folder', cwd: '/w' })
    expect(JSON.stringify(driver.view.draft.options)).toContain('claude-acp/smart')
    const newer = JSON.stringify(optionsFor('claude-acp', 'claude-acp/fast', []))
    driver.answer(
      'session/options',
      JSON.parse(newer.replaceAll('claude-acp/smart', 'claude-acp/newest')),
    )
    expect(JSON.stringify(driver.view.draft.options)).toContain('claude-acp/newest')
  })
})

/** `harnesses/changed` with one harness per state given. */
const harnesses = (...states: string[]) => ({
  jsonrpc: '2.0',
  method: '_ai.localix/harnesses/changed',
  params: {
    changed: [],
    harnesses: states.map((state, at) => ({ id: `agent-${at}`, name: `Agent ${at}`, state })),
  },
})

// A machine with no agent: the daemon refuses the new chat's options. Adding one from the agents
// panel, or one appearing on its own, must bring the options (and with them the model and the
// harness a first prompt starts in) without a reload; before, the draft kept the refusal's empty
// options and a first prompt went nowhere.
describe('the new chat’s options when an agent comes', () => {
  test('asked again when the first agent that runs appears', () => {
    const driver = drafted()
    driver.fail('session/options', -32602, 'Invalid params', 'no harness can run on this machine')
    const before = driver.count('session/options')
    driver.line(harnesses('ready'))
    expect(driver.count('session/options')).toBe(before + 1)
  })

  test('not asked again when the agents that run stay the same', () => {
    const driver = drafted()
    driver.line(harnesses('ready'))
    driver.answer('session/options', optionsFor('agent-0', 'agent-0/fast', []))
    const before = driver.count('session/options')
    driver.line(harnesses('ready', 'missing'))
    expect(driver.count('session/options')).toBe(before)
  })
})

// A provider added a model, or the person signed in with another account: the daemon asked the
// agent again and says it changed. The picker already drawn takes the new models at once, and
// the model the person chose stays chosen.
describe('the new chat’s models when an agent offers others', () => {
  test('asked again, the chosen model kept', () => {
    const driver = drafted()
    driver.answer('session/options', optionsFor('claude-acp', 'claude-acp/fast', []))
    driver.intent({ type: 'draft.option', option: 'model', value: 'claude-acp/smart' })
    const before = driver.count('session/options')
    const said = harnesses('ready')
    driver.line({ ...said, params: { ...said.params, changed: ['agent-0'] } })
    expect(driver.count('session/options')).toBe(before + 1)
    const answer = plain(optionsFor('claude-acp', 'claude-acp/fast', []))
    const newer = JSON.stringify(answer).replaceAll('codex-acp/high', 'codex-acp/newest')
    driver.answer('session/options', JSON.parse(newer))
    const model = must(driver.view.draft.options[0])
    expect(model.value).toBe('claude-acp/smart')
    expect(JSON.stringify(model)).toContain('codex-acp/newest')
  })
})

describe('the agents that run', () => {
  // A server's sheet counts the agents signed in: each one that runs is asked once as the
  // connection is ready and as it comes, not only when the agents panel opens.
  test('each is asked once whether it is signed in, as the connection is ready and as it comes', () => {
    const driver = new Driver().ready()
    const asked = (id: string) =>
      driver
        .sent()
        .filter((each) => each.method === 'auth/status')
        .filter((each) => JSON.stringify(each.params).includes(`"${id}"`))
    expect(asked('claude-acp')).toHaveLength(1)
    expect(asked('codex-acp')).toHaveLength(1)
    driver.line(harnesses('ready', 'missing'))
    expect(asked('agent-0')).toHaveLength(1)
    expect(asked('agent-1')).toHaveLength(0)
    driver.line(harnesses('ready', 'ready'))
    expect(asked('agent-0')).toHaveLength(1)
    expect(asked('agent-1')).toHaveLength(1)
  })
})

describe('the chosen agent', () => {
  // The composer offers the sign-in before anything is sent: the chosen agent is asked once.
  test("the new chat's agent is asked once whether it is signed in", () => {
    const driver = drafted()
    const asks = () =>
      driver
        .sent()
        .filter((each) => each.method === 'auth/status')
        .filter((each) => JSON.stringify(each.params).includes('"claude-acp"'))
    const claude = () => asks().length
    driver.answer('session/options', optionsFor('claude-acp', 'claude-acp/fast', []))
    expect(claude()).toBe(1)
    driver.intent({ type: 'draft.option', option: 'model', value: 'claude-acp/smart' })
    driver.answer('session/options', optionsFor('claude-acp', 'claude-acp/smart', []))
    expect(claude()).toBe(1)
    driver.line({ jsonrpc: '2.0', id: asks()[0]?.id, result: { state: 'unauthenticated' } })
    expect(driver.view.agents.signedIn['claude-acp' as never]).toBe('unauthenticated')
  })
})

describe('a new chat from another agent’s model, picked in a chat that keeps its own', () => {
  test('a model picked for a new chat starts it with that model alone, in its harness and folder', () => {
    const driver = drafted()
    driver.answer('session/options', optionsFor('claude-acp', 'claude-acp/fast', [MODE, FAST]))
    driver.intent({
      type: 'session.new',
      harness: must(harnessId('codex-acp')),
      cwd: '/w/app',
      prompt: null,
      model: { from: must(sessionId('s-old')), option: 'model', value: 'codex-acp/high' },
    })
    expect(driver.last('session/new')?.params).toEqual({
      cwd: '/w/app',
      mcpServers: [],
      configOptions: [{ configId: 'model', type: 'id', value: 'codex-acp/high' }],
      _meta: { 'ai.localix/harness': { id: 'codex-acp' } },
    })
  })

  test('a model picked in a started chat starts the new chat in that chat’s folder', () => {
    const driver = drafted()
    driver.intent({ type: 'session.new', harness: null, cwd: '/w/app', prompt: null, model: null })
    driver.answer('session/new', NEW_RESULT)
    driver.intent({
      type: 'session.new',
      harness: must(harnessId('codex-acp')),
      cwd: null,
      prompt: null,
      model: { from: SID, option: 'model', value: 'codex-acp/high' },
    })
    expect(driver.last('session/new')?.params).toMatchObject({ cwd: '/w/app' })
  })
})
