/**
 * Mode persistence across new chats, cross-harness model switches, and reconnects: picking a mode
 * in a chat or draft persists `chat.modes` per harness, syncs the draft, carries into new sessions
 * started via model picks, and re-applies if `session/resume` resets the mode back to default.
 */
import { describe, expect, test } from 'bun:test'

import { harnessId, sessionId } from '@localix-code/contracts'

import { Driver, must, plain, SID } from './support/driver.ts'
import { initResult, NEW_RESULT, REPLAY_COMPLETE } from './support/fixtures.ts'

const group = (id: string, values: readonly string[]) => ({
  groupId: id,
  name: id,
  options: values.map((value) => ({ name: value, value })),
  _meta: { 'ai.localix/harness': { id, name: id } },
})

const modeOption = (current: string, choices: readonly string[]) => ({
  type: 'select',
  configId: 'mode',
  category: 'mode',
  name: 'Mode',
  currentValue: current,
  options: choices.map((value) => ({ name: value, value })),
})

function optionsFor(harness: string, model: string, mode: object) {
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
      mode,
    ],
    _meta: { 'ai.localix/harness': { id: harness, name: harness } },
  }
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

describe('remembered mode per harness', () => {
  test('picking a mode in the draft persists chat.modes and applies to future cold drafts', () => {
    const driver = drafted()
    driver.answer(
      'session/options',
      optionsFor('claude-acp', 'claude-acp/fast', modeOption('ask', ['ask', 'auto', 'plan'])),
    )
    driver.intent({ type: 'draft.option', option: 'mode', value: 'auto' })
    expect(driver.view.settings.recentModes).toEqual({ 'claude-acp': 'auto' })
    expect(driver.last('_ai.localix/prefs/set')?.params).toEqual({
      key: 'chat.modes',
      value: { 'claude-acp': 'auto' },
    })
  })

  test('remembered mode applies to a cold draft and when prefs arrive after session/options', () => {
    const driver = drafted()
    driver.answer(
      'session/options',
      optionsFor('claude-acp', 'claude-acp/fast', modeOption('ask', ['ask', 'auto'])),
    )
    expect(values(driver)).toEqual({ model: 'claude-acp/fast', mode: 'ask' })

    driver.answer('_ai.localix/prefs/get', { prefs: { 'chat.modes': { 'claude-acp': 'auto' } } })
    expect(values(driver)).toEqual({ model: 'claude-acp/fast', mode: 'auto' })
  })

  test('an explicit local draft mode override is not overwritten by incoming prefs', () => {
    const driver = drafted()
    driver.answer(
      'session/options',
      optionsFor('claude-acp', 'claude-acp/fast', modeOption('ask', ['ask', 'auto', 'plan'])),
    )
    driver.intent({ type: 'draft.option', option: 'mode', value: 'plan' })
    driver.line({
      jsonrpc: '2.0',
      method: '_ai.localix/prefs/changed',
      params: { prefs: { 'chat.modes': { 'claude-acp': 'auto' } } },
    })
    expect(values(driver)).toEqual({ model: 'claude-acp/fast', mode: 'plan' })
  })

  test('switching draft harness applies the target harness’s remembered mode', () => {
    const driver = drafted()
    driver.answer('_ai.localix/prefs/get', {
      prefs: { 'chat.modes': { 'claude-acp': 'auto', 'codex-acp': 'full-auto' } },
    })
    driver.answer(
      'session/options',
      optionsFor('claude-acp', 'claude-acp/fast', modeOption('ask', ['ask', 'auto'])),
    )
    expect(values(driver)).toEqual({ model: 'claude-acp/fast', mode: 'auto' })

    driver.intent({ type: 'draft.option', option: 'mode', value: 'ask' })
    driver.intent({ type: 'draft.option', option: 'model', value: 'codex-acp/high' })
    driver.answer(
      'session/options',
      optionsFor('codex-acp', 'codex-acp/default', modeOption('suggest', ['suggest', 'full-auto'])),
    )
    expect(plain(driver.view.draft.harness)).toBe('codex-acp')
    expect(values(driver)).toEqual({ model: 'codex-acp/high', mode: 'full-auto' })
  })
})

describe('live session mode sync and model-pick carryover', () => {
  test('picking mode in a live session persists chat.modes, syncs same-harness draft, and records chosenMode', () => {
    const driver = drafted()
    driver.answer(
      'session/options',
      optionsFor('claude-acp', 'claude-acp/fast', modeOption('ask', ['ask', 'code'])),
    )
    driver.intent({ type: 'session.new', harness: null, cwd: '/w', prompt: null, model: null })
    driver.answer('session/new', NEW_RESULT)

    driver.intent({ type: 'option', session: SID, option: 'mode', value: 'code' })
    expect(driver.view.settings.recentModes).toEqual({ 'claude-acp': 'code' })
    expect(driver.last('_ai.localix/prefs/set')?.params).toEqual({
      key: 'chat.modes',
      value: { 'claude-acp': 'code' },
    })
    expect(values(driver)).toEqual({ model: 'claude-acp/fast', mode: 'code' })
    expect(driver.state.live[SID]?.chosenMode).toEqual({ option: 'mode', value: 'code' })
  })

  test('starting a new chat via cross-harness model pick includes the remembered mode for that harness', () => {
    const driver = drafted()
    driver.answer('_ai.localix/prefs/get', {
      prefs: { 'chat.modes': { 'codex-acp': 'full-auto' } },
    })
    driver.answer(
      'session/options',
      optionsFor('claude-acp', 'claude-acp/fast', modeOption('ask', ['ask', 'auto'])),
    )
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
      configOptions: [
        { configId: 'model', type: 'id', value: 'codex-acp/high' },
        { configId: 'mode', type: 'id', value: 'full-auto' },
      ],
      _meta: { 'ai.localix/harness': { id: 'codex-acp' } },
    })
  })
})

describe('re-applying chosen mode after resume', () => {
  test('re-applies live session chosenMode when reconnect resume resets mode back to default', () => {
    const driver = drafted()
    driver.intent({ type: 'session.new', harness: null, cwd: '/w', prompt: null, model: null })
    driver.answer('session/new', NEW_RESULT)
    driver.intent({ type: 'option', session: SID, option: 'mode', value: 'code' })
    driver.answer('session/set_config_option', {
      configOptions: optionsFor(
        'claude-acp',
        'claude-acp/fast',
        modeOption('code', ['ask', 'code']),
      ).configOptions,
    })
    const setsBefore = driver.count('session/set_config_option')

    driver.event({ kind: 'exited', code: 1, signal: null, stderr: '' })
    driver.event({ kind: 'due' })
    driver.event({ kind: 'spawned' })
    driver.answer('initialize', initResult())
    driver.line(REPLAY_COMPLETE)
    driver.answer('session/resume', {
      configOptions: optionsFor('claude-acp', 'claude-acp/fast', modeOption('ask', ['ask', 'code']))
        .configOptions,
      _meta: { 'ai.localix/harness': { id: 'claude-acp', name: 'Claude Code' } },
    })

    expect(driver.count('session/set_config_option')).toBe(setsBefore + 1)
    expect(driver.last('session/set_config_option')?.params).toEqual({
      sessionId: SID,
      configId: 'mode',
      type: 'id',
      value: 'code',
    })
  })

  test('does not re-apply mode if resume already kept it or no longer offers that value', () => {
    const driver = drafted()
    driver.intent({ type: 'session.new', harness: null, cwd: '/w', prompt: null, model: null })
    driver.answer('session/new', NEW_RESULT)
    driver.intent({ type: 'option', session: SID, option: 'mode', value: 'code' })
    const setsBefore = driver.count('session/set_config_option')

    driver.event({ kind: 'exited', code: 1, signal: null, stderr: '' })
    driver.event({ kind: 'due' })
    driver.event({ kind: 'spawned' })
    driver.answer('initialize', initResult())
    driver.line(REPLAY_COMPLETE)
    driver.answer('session/resume', {
      configOptions: optionsFor(
        'claude-acp',
        'claude-acp/fast',
        modeOption('code', ['ask', 'code']),
      ).configOptions,
    })
    expect(driver.count('session/set_config_option')).toBe(setsBefore)
  })
})

describe('chosen mode from newly created sessions', () => {
  test('records chosenMode on session/new when created with a remembered mode and restores on resume', () => {
    const driver = drafted()
    driver.answer('_ai.localix/prefs/get', { prefs: { 'chat.modes': { 'claude-acp': 'code' } } })
    driver.answer(
      'session/options',
      optionsFor('claude-acp', 'claude-acp/fast', modeOption('ask', ['ask', 'code'])),
    )
    driver.intent({ type: 'session.new', harness: null, cwd: '/w', prompt: null, model: null })
    driver.answer('session/new', {
      ...NEW_RESULT,
      configOptions: optionsFor(
        'claude-acp',
        'claude-acp/fast',
        modeOption('code', ['ask', 'code']),
      ).configOptions,
    })
    expect(driver.state.live[SID]?.chosenMode).toEqual({ option: 'mode', value: 'code' })

    driver.event({ kind: 'exited', code: 1, signal: null, stderr: '' })
    driver.event({ kind: 'due' })
    driver.event({ kind: 'spawned' })
    driver.answer('initialize', initResult())
    driver.line(REPLAY_COMPLETE)
    driver.answer('session/resume', {
      configOptions: optionsFor('claude-acp', 'claude-acp/fast', modeOption('ask', ['ask', 'code']))
        .configOptions,
    })
    expect(driver.last('session/set_config_option')?.params).toEqual({
      sessionId: SID,
      configId: 'mode',
      type: 'id',
      value: 'code',
    })
  })
})
