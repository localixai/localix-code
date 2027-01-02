/**
 * The session list and whole-session actions, scripted from the protocol page: changes, the list
 * read again whole after a restart, a new session in the
 * harness picked, routed to the page that asked, options set by their type, delete and rename,
 * and refusals the person is told of.
 */
import { describe, expect, test } from 'bun:test'

import { harnessId } from '@localix-code/contracts'

import { Driver, must, SID, VIEW } from './support/driver.ts'
import { CREATED, DELETED, ENTRY, initResult, NEW_RESULT } from './support/fixtures.ts'

describe('the list', () => {
  test('the list read is complete; a deletion removes the row', () => {
    const driver = new Driver().ready()
    expect(driver.view.listing).toBe('complete')
    driver.line(DELETED)
    expect(driver.view.sessions).toEqual([])
    driver.line(CREATED)
    expect(driver.view.sessions.map((row) => [row.id, row.harness?.name, row.turn])).toEqual([
      [SID, 'Claude Code', 'idle'],
    ])
  })

  test('after a restart the list is read again whole and takes the place of the old one', () => {
    const driver = new Driver().ready()
    driver.event({ kind: 'exited', code: 1, signal: null, stderr: '' })
    driver.event({ kind: 'due' })
    driver.event({ kind: 'spawned' })
    const lists = driver.count('session/list')
    driver.answer('initialize', initResult())
    expect(driver.count('session/list')).toBe(lists + 1)
    driver.answer('session/list', { sessions: [{ ...ENTRY, title: 'renamed' }] })
    expect(driver.view.sessions.map((row) => row.title)).toEqual(['renamed'])
  })
})

test('a row says why its last turn ended, and nothing of it while one runs', () => {
  const driver = new Driver().ready()
  const reasonOf = (turn: object) => {
    const { _meta: said, ...entry } = ENTRY
    const session = { ...entry, _meta: { ...said, 'ai.localix/turn': turn } }
    const params = { op: 'updated', sessionId: ENTRY.sessionId, session }
    driver.line({ jsonrpc: '2.0', method: '_ai.localix/sessions/changed', params })
    return driver.view.sessions[0]?.stopReason
  }
  expect(reasonOf({ state: 'idle', stopReason: 'error' })).toBe('error')
  expect(reasonOf({ state: 'running', stopReason: 'error' })).toBeUndefined()
  expect(reasonOf({ state: 'idle' })).toBeUndefined()
})

describe('session actions', () => {
  test('a new session in the picked harness opens and routes the page that asked', () => {
    const driver = new Driver().ready()
    driver.event({
      kind: 'workspace',
      workspace: {
        folders: [{ name: 'shop', path: '/home/ana/shop' }],
        problems: { errors: 0, warnings: 0 },
        changes: 0,
        git: null,
        gitKnown: true,
      },
    })
    driver.intent({
      type: 'session.new',
      harness: must(harnessId('claude-acp')),
      cwd: null,
      prompt: null,
      model: null,
    })
    expect(driver.last('session/new')?.params).toEqual({
      cwd: '/home/ana/shop',
      mcpServers: [],
      _meta: { 'ai.localix/harness': { id: 'claude-acp' } },
    })
    driver.line(CREATED)
    driver.answer('session/new', NEW_RESULT)
    const session = driver.view.open[SID]
    expect(session?.open).toBe('live')
    expect(session?.options.map((option) => option.id)).toEqual(['model', 'mode'])
    const route = driver.effects.findLast(
      (effect) => effect.kind === 'post' && effect.view === VIEW && 'route' in effect.message,
    )
    expect(route).toEqual({
      kind: 'post',
      view: VIEW,
      message: { type: 'route', route: { kind: 'session', session: SID } },
    })
    const persisted = driver.of('persist').at(-1)
    expect(persisted && 'persisted' in persisted ? persisted.persisted.routes[VIEW] : null).toEqual(
      { kind: 'session', session: SID },
    )
  })

  test('with no folder open, a new session is refused with a word to the person', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'session.new', harness: null, cwd: null, prompt: null, model: null })
    expect(driver.count('session/new')).toBe(0)
    expect(driver.of('notify').length).toBe(1)
  })
})

describe('a chat made for another window', () => {
  test('starts with what it names, in the mode the person has, and is a chat as any other', () => {
    const driver = new Driver().ready()
    const options = [{ option: 'model', value: 'codex-acp/default' }]
    const { recentModels, recentModes } = driver.view.settings
    driver.intent({
      type: 'session.new',
      harness: must(harnessId('codex-acp')),
      cwd: '/home/ana/shop',
      prompt: null,
      model: null,
      start: { options },
    })
    expect(driver.last('session/new')?.params).toEqual({
      cwd: '/home/ana/shop',
      mcpServers: [],
      configOptions: [{ configId: 'model', type: 'id', value: 'codex-acp/default' }],
      _meta: { 'ai.localix/harness': { id: 'codex-acp' } },
    })
    const [model, mode] = NEW_RESULT.configOptions
    const asking = { ...NEW_RESULT, configOptions: [model, { ...mode, currentValue: 'ask' }] }
    driver.answer('session/new', asking)
    // Its mode is the person's to choose, and nothing here changes it.
    expect(driver.count('session/set_config_option')).toBe(0)
    // It is no choice of the person's; what they pick in it then is.
    expect(driver.view.settings).toMatchObject({ recentModels, recentModes })
    driver.intent({ type: 'option', session: SID, option: 'model', value: 'claude-acp/smart' })
    expect(driver.view.settings.recentModels[0]).toBe('claude-acp/smart')
  })

  test('opens by the folder it is told of before the list has it', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'session.open', id: SID, cwd: '/home/ana/shop' })
    const at = { sessionId: SID, cwd: '/home/ana/shop' }
    expect(driver.last('session/resume')?.params).toMatchObject(at)
  })
})

describe('a chat not listed yet', () => {
  test('a chat not listed yet opens in the workspace’s one folder, and is resumed there', () => {
    const driver = new Driver()
    driver.event({
      kind: 'workspace',
      workspace: {
        folders: [{ name: 'shop', path: '/home/ana/shop' }],
        problems: { errors: 0, warnings: 0 },
        changes: 0,
        git: null,
        gitKnown: true,
      },
    })
    driver.event({ kind: 'view.opened', view: VIEW, route: { kind: 'session', session: SID } })
    driver.event({ kind: 'spawned' })
    driver.answer('initialize', initResult())
    expect(driver.last('session/resume')?.params).toMatchObject({
      sessionId: SID,
      cwd: '/home/ana/shop',
    })
  })

  test('with two folders open, a chat not listed waits for the list to say where it is', () => {
    const driver = new Driver()
    driver.event({
      kind: 'workspace',
      workspace: {
        folders: [
          { name: 'shop', path: '/home/ana/shop' },
          { name: 'api', path: '/home/ana/api' },
        ],
        problems: { errors: 0, warnings: 0 },
        changes: 0,
        git: null,
        gitKnown: true,
      },
    })
    driver.event({ kind: 'view.opened', view: VIEW, route: { kind: 'session', session: SID } })
    driver.event({ kind: 'spawned' })
    driver.answer('initialize', initResult())
    expect(driver.count('session/resume')).toBe(0)
  })
})

describe('session options', () => {
  test('options are set by their type; a refusal becomes a notice', () => {
    const driver = new Driver().ready()
    driver.event({
      kind: 'workspace',
      workspace: {
        folders: [{ name: 'shop', path: '/home/ana/shop' }],
        problems: { errors: 0, warnings: 0 },
        changes: 0,
        git: null,
        gitKnown: true,
      },
    })
    driver.intent({ type: 'session.new', harness: null, cwd: null, prompt: null, model: null })
    driver.answer('session/new', NEW_RESULT)
    driver.intent({ type: 'option', session: SID, option: 'model', value: 'claude-acp/smart' })
    expect(driver.last('session/set_config_option')?.params).toEqual({
      sessionId: SID,
      configId: 'model',
      type: 'id',
      value: 'claude-acp/smart',
    })
    driver.fail('session/set_config_option', -32602, 'Invalid params', {
      reason: 'not a model this session can take',
    })
    expect(driver.view.open[SID]?.items.at(-1)).toMatchObject({
      kind: 'notice',
      level: 'error',
      text: expect.stringContaining('not a model'),
    })
  })

  test('delete and rename go to the daemon; a refused delete is told', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'session.rename', id: SID, title: 'Fix the checkout page' })
    expect(driver.last('_ai.localix/session/rename')?.params).toEqual({
      sessionId: SID,
      title: 'Fix the checkout page',
    })
    driver.intent({ type: 'session.delete', id: SID })
    driver.fail('session/delete', -32003, 'Forbidden', {
      capability: 'sessions.delete',
      reason: 'denied',
    })
    const notify = driver.of('notify').at(-1)
    expect(notify && 'text' in notify ? notify.text : '').toContain('sessions.delete')
    driver.intent({ type: 'session.delete', id: SID })
    driver.answer('session/delete', {})
    expect(driver.view.sessions).toEqual([])
  })
})
