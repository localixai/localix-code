/**
 * Last-used model persistence for new chats: `models.recent[0]` from prefs and live session model
 * switches keep the draft aligned so clicking New Session opens with the agent and model used last.
 */
import { describe, expect, test } from 'bun:test'

import { Driver, plain, SID } from './support/driver.ts'

const group = (id: string, values: readonly string[]) => ({
  groupId: id,
  name: id,
  options: values.map((value) => ({ name: value, value })),
  _meta: { 'ai.localix/harness': { id, name: id } },
})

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

describe('remembered last-used model for new chats', () => {
  test('prefs recentModels[0] switches a cold draft to that harness and model', () => {
    const driver = drafted()
    driver.line({
      jsonrpc: '2.0',
      method: '_ai.localix/prefs/changed',
      params: { prefs: { 'models.recent': ['codex-acp/high'] } },
    })
    driver.answer('session/options', optionsFor('claude-acp', 'claude-acp/fast', [MODE]))
    expect(driver.count('session/options')).toBe(2)
    expect(driver.last('session/options')?.params).toEqual({
      cwd: '/w',
      _meta: { 'ai.localix/harness': { id: 'codex-acp' } },
    })
    driver.answer('session/options', optionsFor('codex-acp', 'codex-acp/default', [MODE]))
    expect(plain(driver.view.draft.harness)).toBe('codex-acp')
    expect(values(driver)).toEqual({ model: 'codex-acp/high', mode: 'ask' })
  })

  test('prefs arriving after initial session/options still switches an untouched draft', () => {
    const driver = drafted()
    driver.answer('session/options', optionsFor('claude-acp', 'claude-acp/fast', [MODE]))
    expect(plain(driver.view.draft.harness)).toBe('claude-acp')
    driver.line({
      jsonrpc: '2.0',
      method: '_ai.localix/prefs/changed',
      params: { prefs: { 'models.recent': ['codex-acp/high'] } },
    })
    expect(driver.count('session/options')).toBe(2)
    expect(driver.last('session/options')?.params).toEqual({
      cwd: '/w',
      _meta: { 'ai.localix/harness': { id: 'codex-acp' } },
    })
    driver.answer('session/options', optionsFor('codex-acp', 'codex-acp/default', [MODE]))
    expect(plain(driver.view.draft.harness)).toBe('codex-acp')
    expect(values(driver)).toEqual({ model: 'codex-acp/high', mode: 'ask' })
  })

  test('switching model in a live session syncs the new chat draft immediately', () => {
    const driver = drafted()
    driver.answer('session/options', optionsFor('claude-acp', 'claude-acp/fast', [MODE]))
    driver.intent({ type: 'session.new', harness: null, cwd: '/w', prompt: null, model: null })
    driver.answer('session/new', {
      sessionId: SID,
      configOptions: optionsFor('claude-acp', 'claude-acp/fast', []).configOptions,
    })
    driver.intent({ type: 'option', session: SID, option: 'model', value: 'codex-acp/high' })
    expect(plain(driver.view.draft.harness)).toBe('codex-acp')
    expect(driver.last('session/options')?.params).toEqual({
      cwd: '/w',
      _meta: { 'ai.localix/harness': { id: 'codex-acp' } },
    })
  })
})
