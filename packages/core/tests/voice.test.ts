/**
 * Voice in the core: the languages read and followed, and a voice whose page speaks before localixd
 * has named it: its sound waits and goes in order, and it ends once for its page however it ends.
 */
import { describe, expect, test } from 'bun:test'

import type { VoiceSaid } from '@localix-code/contracts'
import { viewId } from '@localix-code/contracts'

import { Driver, must, VIEW } from './support/driver.ts'

const STATE = {
  engine: { at: 'ready' },
  packs: [
    {
      id: 'en-ru-uk',
      size: 9,
      languages: [{ code: 'en', name: 'English' }],
      state: { at: 'coming', got: 3, size: 9 },
    },
    { id: 'fr-de', size: 9, languages: [], state: { at: 'melted' } },
  ],
  languages: ['en'],
  microphone: true,
}
const START = { type: 'voice.start', id: 'v', source: 'client', phrases: ['', 'review'] } as const

const said = (driver: Driver, id = 'v'): readonly VoiceSaid[] =>
  driver.of('post').flatMap((effect) => {
    const message = effect.kind === 'post' ? effect.message : null
    return message?.type === 'voice' && message.id === id ? [message.said] : []
  })
const told = (driver: Driver, what: string, params: object) =>
  driver.line({ jsonrpc: '2.0', method: `_ai.localix/voice/${what}`, params })
const sounds = (driver: Driver) =>
  driver
    .sent()
    .filter(({ method }) => method === '_ai.localix/voice/audio')
    .map(({ params }) => params)

describe('the languages', () => {
  test('are read once localixd is ready, and a stand it does not know is not here', () => {
    const driver = new Driver().ready()
    driver.answer('_ai.localix/voice/read', STATE)
    const { voice } = driver.replayed()
    expect(voice?.packs.map(({ state }) => state)).toEqual([
      { at: 'coming', got: 3, size: 9 },
      { at: 'absent' },
    ])
  })

  test('a localixd that hears nothing shows nothing of it', () => {
    const driver = new Driver().ready()
    driver.fail('_ai.localix/voice/read', -32_601, 'no such method')
    expect(driver.replayed().voice).toBeNull()
  })
})

describe('a voice', () => {
  test('its sound waits for its name and goes in order, Done after it', () => {
    const driver = new Driver().ready()
    driver.intent(START)
    expect(driver.last('_ai.localix/voice/start')?.params).toEqual({
      source: 'client',
      phrases: ['review'],
    })
    driver.intent({ type: 'voice.audio', id: 'v', data: 'AA==' })
    driver.intent({ type: 'voice.audio', id: 'v', data: 'AQ==' })
    driver.intent({ type: 'voice.finish', id: 'v' })
    expect(sounds(driver)).toEqual([])
    expect(driver.count('_ai.localix/voice/finish')).toBe(0)
    driver.answer('_ai.localix/voice/start', { voice: 'd1' })
    expect(sounds(driver)).toEqual([
      { voice: 'd1', data: 'AA==' },
      { voice: 'd1', data: 'AQ==' },
    ])
    driver.answer('_ai.localix/voice/finish', { text: 'Hello', language: 'en' })
    expect(said(driver)).toEqual([{ at: 'finished', text: 'Hello' }])
  })

  test('cancelled before its name, it is cancelled as the name comes and says nothing', () => {
    const driver = new Driver().ready()
    driver.intent(START)
    driver.intent({ type: 'voice.cancel', id: 'v' })
    driver.answer('_ai.localix/voice/start', { voice: 'd1' })
    expect(driver.last('_ai.localix/voice/cancel')?.params).toEqual({ voice: 'd1' })
    expect(said(driver)).toEqual([])
  })

  test('ended by localixd while Done waits, it ends once', () => {
    const driver = new Driver().ready()
    driver.intent(START)
    driver.answer('_ai.localix/voice/start', { voice: 'd1' })
    told(driver, 'heard', { voice: 'd1', settled: 'Hi', open: 'all', level: 0.5, language: 'en' })
    told(driver, 'heard', { voice: 'other', settled: 'No', open: '', level: 0, language: null })
    driver.intent({ type: 'voice.finish', id: 'v' })
    told(driver, 'ended', { voice: 'd1', why: 'too-long' })
    driver.fail('_ai.localix/voice/finish', -32_600, 'it ended')
    expect(said(driver)).toEqual([
      { at: 'heard', settled: 'Hi', open: 'all', level: 0.5, done: null },
      { at: 'ended', why: 'too-long' },
    ])
  })

  test('begun with no connection, it ends at once', () => {
    const driver = new Driver()
    driver.intent(START)
    expect(said(driver)).toEqual([{ at: 'ended', why: 'offline' }])
  })
})

/** What went to localixd of voices, in order. */
const went = (driver: Driver): readonly string[] =>
  driver
    .sent()
    .flatMap(({ method }) => (method?.startsWith('_ai.localix/voice/') ? [method.slice(18)] : []))
    .filter((method) => method !== 'read')

describe('one voice at a time', () => {
  const NEXT = { ...START, id: 'w' } as const

  test('one begun as another is dropped before its name waits for that to end, its sound with it', () => {
    const driver = new Driver().ready()
    driver.intent(START)
    driver.intent({ type: 'voice.cancel', id: 'v' })
    driver.intent(NEXT)
    driver.intent({ type: 'voice.audio', id: 'w', data: 'AA==' })
    expect(went(driver)).toEqual(['start'])
    driver.answer('_ai.localix/voice/start', { voice: 'd1' })
    expect(went(driver)).toEqual(['start', 'cancel', 'start'])
    driver.answer('_ai.localix/voice/start', { voice: 'd2' })
    expect(sounds(driver)).toEqual([{ voice: 'd2', data: 'AA==' }])
    told(driver, 'heard', { voice: 'd2', settled: 'Hi', open: '', level: 0.5, language: 'en' })
    expect([said(driver), said(driver, 'w')]).toEqual([
      [],
      [{ at: 'heard', settled: 'Hi', open: '', level: 0.5, done: null }],
    ])
  })

  test('one that is refused after it was dropped lets the next one begin', () => {
    const driver = new Driver().ready()
    driver.intent(START)
    driver.intent({ type: 'voice.cancel', id: 'v' })
    driver.intent(NEXT)
    driver.fail('_ai.localix/voice/start', -32_600, 'no language')
    expect(went(driver)).toEqual(['start', 'start'])
    expect(said(driver)).toEqual([])
  })

  test('the last words of one are waited for', () => {
    const driver = new Driver().ready()
    driver.intent(START)
    driver.answer('_ai.localix/voice/start', { voice: 'd1' })
    driver.intent({ type: 'voice.finish', id: 'v' })
    driver.intent(NEXT)
    expect(went(driver)).toEqual(['start', 'finish'])
    driver.answer('_ai.localix/voice/finish', { text: 'Hello', language: 'en' })
    expect(said(driver)).toEqual([{ at: 'finished', text: 'Hello' }])
    expect(went(driver)).toEqual(['start', 'finish', 'start'])
  })

  test('one dropped or done while it waits asks nothing more of localixd than that', () => {
    const driver = new Driver().ready()
    driver.intent(START)
    driver.intent({ type: 'voice.cancel', id: 'v' })
    driver.intent(NEXT)
    driver.intent({ type: 'voice.cancel', id: 'w' })
    driver.intent({ ...START, id: 'x' })
    driver.intent({ type: 'voice.finish', id: 'x' })
    driver.answer('_ai.localix/voice/start', { voice: 'd1' })
    driver.answer('_ai.localix/voice/start', { voice: 'd2' })
    expect(went(driver)).toEqual(['start', 'cancel', 'start', 'finish'])
    expect(said(driver, 'w')).toEqual([])
  })

  test('begun on another page, it ends the one that is heard, which is told', () => {
    const driver = new Driver().ready()
    driver.intent(START)
    driver.answer('_ai.localix/voice/start', { voice: 'd1' })
    driver.intent(NEXT, must(viewId('editor')))
    expect(went(driver)).toEqual(['start', 'cancel', 'start'])
    expect(said(driver)).toEqual([{ at: 'ended', why: 'broken' }])
  })

  test('the connection’s end is the end of one that waits, and begins none', () => {
    const driver = new Driver().ready()
    driver.intent(START)
    driver.intent({ type: 'voice.cancel', id: 'v' })
    driver.intent(NEXT)
    driver.event({ kind: 'exited', code: 1, signal: null, stderr: '' })
    expect([said(driver), said(driver, 'w')]).toEqual([[], [{ at: 'ended', why: 'offline' }]])
    expect(went(driver)).toEqual(['start'])
  })
})

const closes = (driver: Driver, view = VIEW) =>
  driver.event({ kind: 'view.closed', view, returns: false })

describe('a page that goes away', () => {
  test('takes its voice with it, and no other page’s', () => {
    const driver = new Driver().ready()
    driver.intent(START)
    driver.answer('_ai.localix/voice/start', { voice: 'd1' })
    closes(driver, must(viewId('editor')))
    expect(went(driver)).toEqual(['start'])
    closes(driver)
    expect(driver.last('_ai.localix/voice/cancel')?.params).toEqual({ voice: 'd1' })
  })

  test('takes one that has no name yet as the name comes', () => {
    const driver = new Driver().ready()
    driver.intent(START)
    closes(driver)
    driver.answer('_ai.localix/voice/start', { voice: 'd1' })
    expect(went(driver)).toEqual(['start', 'cancel'])
  })
})

const cancels = (driver: Driver) =>
  driver
    .sent()
    .filter(({ method }) => method === '_ai.localix/voice/cancel')
    .map(({ params }) => params)

const MODEL = {
  name: 'Nets',
  maker: 'Makers',
  license: 'MIT',
  page: 'https://a.example/nets',
}

describe('a text said aloud', () => {
  const SAY = {
    type: 'voice.say',
    id: 'a',
    text: 'Done.',
    speaker: 'female',
    language: 'en',
  } as const

  test('what it is said with is told, brought and removed', () => {
    const driver = new Driver().ready()
    driver.answer('_ai.localix/voice/read', {
      ...STATE,
      speech: { size: 59, state: { at: 'absent' }, languages: ['en'], model: MODEL },
      hears: { ...MODEL, page: 'javascript:alert(1)' },
    })
    expect(driver.replayed().voice?.speech).toEqual({
      size: 59,
      state: { at: 'absent' },
      languages: ['en'],
      model: MODEL,
    })
    // Its page becomes a link: one that is no address of the web is none.
    expect(driver.replayed().voice?.hears).toBeNull()
    driver.intent({ type: 'voice.speech', on: true })
    driver.answer('_ai.localix/voice/speech', STATE)
    expect(driver.replayed().voice?.speech).toBeNull()
  })

  test('its sound goes to the page that asked, then its end', () => {
    const driver = new Driver().ready()
    driver.intent(SAY)
    driver.answer('_ai.localix/voice/say', { voice: 's-1' })
    told(driver, 'spoke', { voice: 's-1', data: 'AAA=' })
    told(driver, 'spoke', { voice: 's-0', data: 'BBA=' })
    told(driver, 'spoken', { voice: 's-1', why: null })
    told(driver, 'spoke', { voice: 's-1', data: 'CCA=' })
    expect(said(driver, 'a')).toEqual([
      { at: 'spoke', data: 'AAA=' },
      { at: 'spoken', failed: false },
    ])
  })

  test('one that broke off is told as that, and one its connection took with it is not', () => {
    const driver = new Driver().ready()
    driver.intent(SAY)
    driver.answer('_ai.localix/voice/say', { voice: 's-1' })
    told(driver, 'spoken', { voice: 's-1', why: 'broken' })
    expect(said(driver, 'a')).toEqual([{ at: 'spoken', failed: true }])
    driver.intent({ ...SAY, id: 'b' })
    driver.answer('_ai.localix/voice/say', { voice: 's-2' })
    driver.event({ kind: 'exited', code: 1, signal: null, stderr: '' })
    expect(said(driver, 'b')).toEqual([{ at: 'spoken', failed: false }])
  })

  test('one let go before it had a name is ended as the name comes, and the next one stands', () => {
    const driver = new Driver().ready()
    driver.intent(SAY)
    driver.intent({ type: 'voice.hush', id: 'a' })
    driver.answer('_ai.localix/voice/say', { voice: 's-1' })
    expect(cancels(driver)).toEqual([{ voice: 's-1' }])
    driver.intent({ ...SAY, id: 'b' })
    driver.answer('_ai.localix/voice/say', { voice: 's-2' })
    driver.intent({ type: 'voice.hush', id: 'a' })
    expect(cancels(driver)).toHaveLength(1)
    driver.intent({ type: 'voice.hush', id: 'b' })
    expect(cancels(driver).at(-1)).toEqual({ voice: 's-2' })
    expect(said(driver, 'b')).toEqual([])
  })

  test('a refusal and an old localixd end it for its page', () => {
    const driver = new Driver().ready()
    driver.intent(SAY)
    driver.fail('_ai.localix/voice/say', -32_600, 'nothing to speak with is here')
    expect(said(driver, 'a')).toEqual([{ at: 'spoken', failed: true }])
  })
})
