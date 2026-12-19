/**
 * The person's settings, kept by localixd for every client: asked once it is ready, a change
 * shown at once and sent, another client's change followed, the model picked last first in the
 * recent list, and a refused change said and the map asked again.
 */
import { describe, expect, test } from 'bun:test'

import type { SettingsView } from '@localix-code/contracts'

import { Driver, plain } from './support/driver.ts'

const settings = (driver: Driver) => plain(driver.replayed().settings) as SettingsView
const flags = (driver: Driver) => plain(driver.replayed().flags)

describe('the settings kept by localixd', () => {
  test('are asked once it is ready, and shown as it answers, the rest at their defaults', () => {
    const driver = new Driver().ready()
    expect(driver.count('_ai.localix/prefs/get')).toBe(1)
    driver.answer('_ai.localix/prefs/get', { prefs: { 'chat.enter-sends': false } })
    expect(settings(driver)).toEqual({
      enterSends: false,
      showThoughts: false,
      implicitContext: true,
      recentModels: [],
      recentModes: {},
      commitInstructions: '',
      commandNotice: '30s',
      notifications: 'all',
    })
  })

  test('a value of the wrong kind reads as the default', () => {
    const driver = new Driver().ready()
    driver.answer('_ai.localix/prefs/get', { prefs: { 'chat.enter-sends': 'yes' } })
    expect(settings(driver).enterSends).toBe(true)
  })

  test('a change shows at once and is sent under its key', () => {
    const driver = new Driver().ready()
    driver.answer('_ai.localix/prefs/get', { prefs: {} })
    driver.intent({ type: 'setting', field: 'showThoughts', value: true })
    expect(settings(driver).showThoughts).toBe(true)
    expect(driver.last('_ai.localix/prefs/set')?.params).toEqual({
      key: 'chat.show-thoughts',
      value: true,
    })
  })

  test('a value a setting does not take is not sent', () => {
    const driver = new Driver().ready()
    driver.answer('_ai.localix/prefs/get', { prefs: {} })
    driver.intent({ type: 'setting', field: 'enterSends', value: 'no' })
    expect(driver.count('_ai.localix/prefs/set')).toBe(0)
  })

  test('another client’s change is followed', () => {
    const driver = new Driver().ready()
    driver.line({
      jsonrpc: '2.0',
      method: '_ai.localix/prefs/changed',
      params: { prefs: { 'git.commit-instructions': 'Conventional Commits' } },
    })
    expect(settings(driver).commitInstructions).toBe('Conventional Commits')
  })

  test('the model picked for a new chat goes first in the recent list', () => {
    const driver = new Driver().ready()
    driver.answer('_ai.localix/prefs/get', { prefs: { 'models.recent': ['a', 'b'] } })
    driver.intent({ type: 'setting', field: 'recentModels', value: ['b', 'a'] })
    expect(settings(driver).recentModels).toEqual(['b', 'a'])
  })

  test('a refused change is said, and the map is asked again', () => {
    const driver = new Driver().ready()
    driver.answer('_ai.localix/prefs/get', { prefs: {} })
    driver.intent({ type: 'setting', field: 'showThoughts', value: true })
    driver.fail('_ai.localix/prefs/set', -32602, 'Invalid params')
    expect(driver.count('_ai.localix/prefs/get')).toBe(2)
  })
})

describe('the page flags kept by localixd', () => {
  test('are unknown until localixd answers, then every `page.` key that is true', () => {
    const driver = new Driver().ready()
    expect(flags(driver)).toBeNull()
    driver.answer('_ai.localix/prefs/get', {
      prefs: {
        'page.welcome-seen.vscode': true,
        'page.drop.shift-hint-seen': 'yes',
        'chat.enter-sends': true,
      },
    })
    expect(flags(driver)).toEqual({ 'welcome-seen.vscode': true })
  })

  test('a flag set shows at once and is kept as `page.<name>`; cleared, its key goes', () => {
    const driver = new Driver().ready()
    driver.answer('_ai.localix/prefs/get', { prefs: {} })
    driver.intent({ type: 'flag', name: 'sessions.all-folders', on: true })
    expect(flags(driver)).toEqual({ 'sessions.all-folders': true })
    expect(driver.last('_ai.localix/prefs/set')?.params).toEqual({
      key: 'page.sessions.all-folders',
      value: true,
    })
    driver.intent({ type: 'flag', name: 'sessions.all-folders', on: false })
    expect(flags(driver)).toEqual({})
    expect(driver.last('_ai.localix/prefs/set')?.params).toEqual({
      key: 'page.sessions.all-folders',
      value: null,
    })
  })

  test('a flag set before localixd answered is sent, and still unknown till it answers', () => {
    const driver = new Driver().ready()
    driver.intent({ type: 'flag', name: 'welcome-seen.desktop', on: true })
    expect(driver.count('_ai.localix/prefs/set')).toBe(1)
    expect(flags(driver)).toBeNull()
  })

  test('another client’s flag is followed', () => {
    const driver = new Driver().ready()
    driver.line({
      jsonrpc: '2.0',
      method: '_ai.localix/prefs/changed',
      params: { prefs: { 'page.welcome-seen.chrome': true } },
    })
    expect(flags(driver)).toEqual({ 'welcome-seen.chrome': true })
  })

  test('a name the daemon could not keep is not sent', () => {
    const driver = new Driver().ready()
    driver.answer('_ai.localix/prefs/get', { prefs: {} })
    driver.intent({ type: 'flag', name: 'Bad Name', on: true })
    expect(driver.count('_ai.localix/prefs/set')).toBe(0)
  })
})
