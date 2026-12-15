/**
 * The app's update as the page reads it from the shell (the phone plugin's, the Mac's): each of
 * its states, how a ready one is finished, the phone's automatic setting (none where there are no
 * servers) and the last look, read at the edge with anything else dropped.
 */
import { describe, expect, test } from 'bun:test'

import { UPDATE_EVENT, updateStateOf } from '../src/host/app-update-wire.ts'

const state = (app: unknown) => ({
  version: '0.1.0',
  app,
  auto: true,
  checking: false,
  checked: 1_733_400_000,
  error: null,
  signed: true,
})

describe("the app's update", () => {
  test('each state reads whole', () => {
    expect(updateStateOf(state({ state: 'current' }))?.app).toEqual({ state: 'current' })
    expect(
      updateStateOf(state({ state: 'available', to: '0.2.0', size: 31_000_000, urgent: true }))
        ?.app,
    ).toEqual({ state: 'available', to: '0.2.0', size: 31_000_000, urgent: true })
    expect(updateStateOf(state({ state: 'downloading', to: '0.2.0', done: 1.7 }))?.app).toEqual({
      state: 'downloading',
      to: '0.2.0',
      done: 1,
    })
    expect(updateStateOf(state({ state: 'asked', to: '0.2.0' }))?.app.state).toBe('asked')
    expect(updateStateOf(state({ state: 'failed', why: 'did not match' }))?.app).toEqual({
      state: 'failed',
      to: null,
      why: 'did not match',
    })
  })

  test('the look and the setting read, the time in milliseconds', () => {
    const read = updateStateOf({ ...state({ state: 'current' }), auto: false, error: 'offline' })
    expect(read?.checked).toBe(1_733_400_000_000)
    expect(read?.auto).toBe(false)
    expect(read?.error).toBe('offline')
    expect(read?.signed).toBe(true)
    expect(updateStateOf({ ...state({ state: 'current' }), auto: undefined })?.auto).toBeNull()
    expect(read?.finish).toBe('installer')
    const mac = updateStateOf({ ...state({ state: 'ready', to: '0.2.0' }), finish: 'restart' })
    expect(mac?.finish).toBe('restart')
  })

  test('what does not read is dropped', () => {
    expect(updateStateOf(state({ state: 'installing', to: '0.2.0' }))).toBeNull()
    expect(updateStateOf(state({ state: 'available', to: '0.2.0' }))).toBeNull()
    expect(updateStateOf({ app: { state: 'current' } })).toBeNull()
    expect(updateStateOf('nonsense')).toBeNull()
  })

  test('the shell tells the state by one event', () => {
    expect(UPDATE_EVENT).toBe('update://state')
  })
})
