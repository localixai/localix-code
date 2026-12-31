/** Which packs a choice of languages brings, and what a device is offered first. */
import { expect, test } from 'bun:test'
import type { VoicePack, VoiceStand, VoiceView } from '@localix-code/contracts'

import { everyLanguage, offered, packsFor } from '../src/voice/languages.ts'

const pack = (id: string, at: VoiceStand = { at: 'absent' }): VoicePack => ({
  id,
  size: 1,
  languages: id.split('-').map((code) => ({ code, name: code.toUpperCase() })),
  state: at,
})
const view = (...packs: readonly VoicePack[]): VoiceView => ({
  engine: { at: 'absent' },
  packs,
  languages: [],
  microphone: false,
  speech: null,
  hears: null,
})
const ids = (packs: readonly VoicePack[]) => packs.map(({ id }) => id)

test('the fewest packs that cover the choice', () => {
  const all = view(pack('en-ru-uk'), pack('en-es-it-pt'), pack('fr-de'))
  expect(ids(packsFor(all, ['en', 'es']))).toEqual(['en-es-it-pt'])
  expect(ids(packsFor(all, ['en']))).toEqual(['en-ru-uk'])
  expect(ids(packsFor(all, ['ru', 'de']))).toEqual(['en-ru-uk', 'fr-de'])
  expect(packsFor(all, ['xx'])).toEqual([])
})

test('what is here brings nothing, and what is on its way is not brought twice', () => {
  const here = view(pack('en-ru-uk', { at: 'ready' }), pack('en-fa'))
  expect(packsFor(here, ['en', 'ru'])).toEqual([])
  const coming = view(pack('en-ru-uk'), pack('en-fa', { at: 'coming', got: 0, size: 1 }))
  expect(ids(packsFor(coming, ['en']))).toEqual(['en-fa'])
})

test('a language in two packs is one row, and the device’s own come first', () => {
  const all = view(pack('en-ru-uk'), pack('en-es-it-pt'))
  expect(everyLanguage(all).map(({ code }) => code)).toEqual(['en', 'es', 'it', 'pt', 'ru', 'uk'])
  expect(offered(all, ['ru-RU', 'en-US', 'xx']).map(({ code }) => code)).toEqual(['ru', 'en'])
})
