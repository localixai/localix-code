/**
 * The person's settings, kept by localixd for every client: asked once it is ready, a change
 * shown at once and sent, another client's change followed, the model picked last first in the
 * recent list, and a refused change said and the map asked again.
 */
import { describe, expect, test } from 'bun:test'

import type { SettingsView } from '@localix-code/contracts'

import { Driver, plain } from './support/driver.ts'

const settings = (driver: Driver) => plain(driver.replayed().settings) as SettingsView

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
      commitInstructions: '',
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
