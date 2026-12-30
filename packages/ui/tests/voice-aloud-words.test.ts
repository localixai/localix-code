/** What of an answer is said aloud: its beginning, in whole sentences, with nothing that is only for the eye; and in which language. */
import { expect, test } from 'bun:test'

import { aloud, languageOf } from '../src/voice/aloud-words.ts'

test('marks, code, tables, addresses and folders are left to the eye', () => {
  const answer = [
    '## Готово',
    '',
    'Исправил **ошибку** в `packages/ui/src/voice/call.ts`, см. [отчёт](https://a.example/x).',
    '```ts',
    'const secret = 1. // not this',
    '```',
    '| a | b |',
    '|---|---|',
    '---',
    '- Тесты прошли: 12 из 12',
  ].join('\n')
  expect(aloud(answer)).toBe(
    'Готово. Исправил ошибку в call.ts, см. отчёт. Тесты прошли: 12 из 12.',
  )
})

test('only the beginning is said, and never half a sentence', () => {
  const sentence = 'This is one sentence of the answer that goes on for quite a while longer.'
  const said = aloud(Array.from({ length: 20 }, () => sentence).join(' '))
  expect(said.length).toBeLessThan(340)
  expect(said.endsWith('longer.')).toBe(true)
})

test('an answer that is all code says nothing, one cut short is said as far as it is', () => {
  expect(aloud('```sh\nls\n```')).toBe('')
  expect(aloud('Look:\n```sh\nls')).toBe('Look:')
  expect(aloud('')).toBe('')
})

test('the language is told by the letters, and then by what the person speaks', () => {
  expect(languageOf('Готово.', ['en', 'ru'])).toBe('ru')
  expect(languageOf('Готово.', ['uk', 'en'])).toBe('uk')
  expect(languageOf('Все зроблено, її немає.', ['ru'])).toBe('uk')
  expect(languageOf('완료했습니다.', [])).toBe('ko')
  expect(languageOf('Fertig, alles grün.', ['en', 'de', 'ru'])).toBe('de')
  expect(languageOf('The tests pass and it is done.', ['de'])).toBe('en')
  expect(languageOf('OK', ['ru'])).toBe('en')
})
