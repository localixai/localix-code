/**
 * What a page asked localixd to bring for voice: on its way from the press on, and where it does not come why, so no page waits for
 * what never will.
 */
import { describe, expect, test } from 'bun:test'

import { Driver } from './support/driver.ts'

const PACK = { id: 'en-ru-uk', size: 9, languages: [{ code: 'en', name: 'English' }] }
const VOICE = { engine: { at: 'ready' }, languages: ['en'], microphone: true }
/** Nothing of it is here, and then the languages are on their way. */
const AWAY = {
  ...VOICE,
  packs: [{ ...PACK, state: { at: 'absent' } }],
  speech: { size: 5, state: { at: 'absent' }, languages: ['en'] },
}
const COMES = { ...AWAY, packs: [{ ...PACK, state: { at: 'coming', got: 3, size: 9 } }] }
const ADD = { type: 'voice.add', pack: 'en-ru-uk', languages: ['en'] } as const
const SPEAK = { type: 'voice.speech', on: true } as const

const told = (driver: Driver, params: object) =>
  driver.line({ jsonrpc: '2.0', method: '_ai.localix/voice/changed', params })
const away = (): Driver => {
  const driver = new Driver().ready()
  driver.answer('_ai.localix/voice/read', AWAY)
  return driver
}
const packOf = (driver: Driver) => driver.replayed().voice?.packs[0]?.state
const speechOf = (driver: Driver) => driver.replayed().voice?.speech?.state

describe('what a page asked to be brought', () => {
  test('is on its way from the press on, whatever localixd says of others meanwhile', () => {
    const driver = away()
    driver.intent(ADD)
    driver.intent(SPEAK)
    expect(packOf(driver)).toEqual({ at: 'coming', got: 0, size: 9 })
    expect(speechOf(driver)).toEqual({ at: 'coming', got: 0, size: 5 })
    told(driver, AWAY)
    expect(packOf(driver)).toEqual({ at: 'coming', got: 0, size: 9 })
    driver.answer('_ai.localix/voice/add', COMES)
    expect(packOf(driver)).toEqual({ at: 'coming', got: 3, size: 9 })
    // It came, and was taken away since: what was asked once is not asked for ever.
    told(driver, { ...AWAY, packs: [{ ...PACK, state: { at: 'ready' } }] })
    told(driver, AWAY)
    expect(packOf(driver)).toEqual({ at: 'absent' })
  })

  test('refused, it did not come and says why until it is asked for again', () => {
    const driver = away()
    driver.intent(ADD)
    driver.fail('_ai.localix/voice/add', -32_003, 'not allowed', { capability: 'daemon.update' })
    driver.intent(SPEAK)
    driver.fail('_ai.localix/voice/speech', -32_603, 'it broke')
    told(driver, AWAY)
    expect(packOf(driver)).toEqual({ at: 'failed', why: 'refused' })
    expect(speechOf(driver)).toEqual({ at: 'failed', why: 'broken' })
    driver.intent(ADD)
    expect(packOf(driver)).toEqual({ at: 'coming', got: 0, size: 9 })
  })

  test('lost with the connection, it did not come, unless localixd had heard of it', () => {
    const driver = away()
    driver.intent(ADD)
    driver.event({ kind: 'exited', code: 1, signal: null, stderr: '' })
    expect(packOf(driver)).toEqual({ at: 'failed', why: 'offline' })
    driver.ready()
    driver.answer('_ai.localix/voice/read', COMES)
    expect(packOf(driver)).toEqual({ at: 'coming', got: 3, size: 9 })
  })

  test('one that was on its way as localixd went, and that knows nothing of it now, has stopped', () => {
    const goes = (): Driver => {
      const driver = away()
      driver.intent(ADD)
      driver.answer('_ai.localix/voice/add', COMES)
      driver.event({ kind: 'exited', code: 1, signal: null, stderr: '' })
      // It may well go on there: only the line to it is gone.
      expect(packOf(driver)).toEqual({ at: 'coming', got: 3, size: 9 })
      return driver.ready()
    }
    const lives = goes()
    lives.answer('_ai.localix/voice/read', COMES)
    expect(packOf(lives)).toEqual({ at: 'coming', got: 3, size: 9 })
    const began = goes()
    began.answer('_ai.localix/voice/read', AWAY)
    expect(packOf(began)).toEqual({ at: 'failed', why: 'stopped' })
  })
})

describe('one that was asked for', () => {
  test('again is on its way at once, though localixd still says that it failed', () => {
    const FAILED = { ...AWAY, packs: [{ ...PACK, state: { at: 'failed', why: 'offline' } }] }
    const driver = away()
    told(driver, FAILED)
    driver.intent(ADD)
    // The voice for answers comes meanwhile, and all of voice is told with each piece of it.
    told(driver, FAILED)
    expect(packOf(driver)).toEqual({ at: 'coming', got: 0, size: 9 })
    driver.answer('_ai.localix/voice/add', COMES)
    expect(packOf(driver)).toEqual({ at: 'coming', got: 3, size: 9 })
  })

  test('and was stopped by another device has stopped; taken away here it is simply not here', () => {
    const comes = (): Driver => {
      const driver = away()
      driver.intent(ADD)
      driver.answer('_ai.localix/voice/add', COMES)
      return driver
    }
    const other = comes()
    told(other, AWAY)
    expect(packOf(other)).toEqual({ at: 'failed', why: 'stopped' })
    told(other, COMES)
    expect(packOf(other)).toEqual({ at: 'coming', got: 3, size: 9 })
    const own = comes()
    own.intent({ type: 'voice.remove', pack: 'en-ru-uk' })
    told(own, AWAY)
    expect(packOf(own)).toEqual({ at: 'absent' })
  })

  test('a change that was refused is said', () => {
    const driver = away()
    driver.intent({ type: 'voice.remove', pack: 'en-ru-uk' })
    driver.fail('_ai.localix/voice/remove', -32_003, 'not allowed')
    expect(driver.of('notify').map((effect) => effect.kind === 'notify' && effect.text)).toEqual([
      'The language could not be removed: Not allowed on this device: not allowed',
    ])
  })
})
