/** What of an answer is said aloud: its beginning, in whole sentences, with nothing that is only for the eye; and in which language. */
import { expect, test } from 'bun:test'

import { aloud, languageOf, opening } from '../src/voice/aloud-words.ts'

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
  expect(aloud(answer)).toBe('Исправил ошибку в call.ts, см. отчёт.')
})

test('the first two sentences, without a section title, a list of details or a later paragraph', () => {
  expect(
    aloud('## Result\n\nDraft saved. Nothing sent. Want to see it?\n## Details\n- Updated.'),
  ).toBe('Draft saved. Nothing sent.')
  expect(aloud('Saved.\n\n## Details\nThe file moved.')).toBe('Saved.')
  expect(aloud('Saved.\n\n- File updated.')).toBe('Saved.')
  expect(aloud('Saved.\n\nFurther information.')).toBe('Saved.')
  expect(aloud('## Summary\n- Saved\n- Not sent\n- Updated')).toBe('Saved. Not sent.')
  expect(aloud('## Saved')).toBe('Saved.')
})

test('sentence boundaries do not need a space or a full stop in Latin script', () => {
  expect(aloud('保存しました。未送信です！続けますか？')).toBe('保存しました。未送信です！')
  expect(aloud('انتهى العمل. هل نتابع؟ هذا مثال.')).toBe('انتهى العمل. هل نتابع؟')
  expect(aloud('The file is 1.5 MB. No need to retry. More.')).toBe(
    'The file is 1.5 MB. No need to retry.',
  )
})

test('a long sentence cannot split a grapheme, and a long second sentence is left out', () => {
  const cluster = '👩🏽‍💻'
  const long = `A${cluster.repeat(300)}`
  const spoken = aloud(long)
  expect(spoken.length).toBeLessThan(300)
  expect(spoken.endsWith('…')).toBe(true)
  expect(spoken.replaceAll(cluster, '')).toBe('A…')
  expect(aloud(`All saved. ${long}`)).toBe('All saved.')
})

test('only the beginning is said, and never half a sentence', () => {
  const sentence = 'This is one sentence of the answer that goes on for quite a while longer.'
  const said = aloud(Array.from({ length: 20 }, () => sentence).join(' '))
  expect(said.length).toBeLessThan(340)
  expect(said.endsWith('longer.')).toBe(true)
})

/** Answers as agents write them. */
const ANSWERS = [
  'Saved.\n\nFurther information.',
  '## Result\n\nDraft saved. Nothing sent. Want to see it?\n## Details\n- Updated.',
  '- Saved\n- Not sent\n- Updated\n\nThat is all.',
  'The file is 1.5 MB. No need to retry. 2 files are left. More.',
  'Исправил **ошибку** в `packages/ui/src/voice/call.ts`, см. [отчёт](https://a.example/x). Тесты прошли. Дальше?',
  'Look:\n```sh\nls. Then. More.\n```\nThat lists them.',
  '保存しました。未送信です！続けますか？',
  'One line\nof the same sentence. And one more.\n\n| a | b |\n|---|---|',
]

test('while the rest is written the opening is said as soon as nothing after it can change it', () => {
  for (const answer of ANSWERS) {
    const all = Array.from(answer, (_, at) => opening(answer.slice(0, at)))
    const first = all.findIndex((said) => said !== '')
    expect(new Set(all.slice(first))).toEqual(new Set([aloud(answer)]))
    // Before its end: that is what is won.
    expect(first).toBeGreaterThan(0)
    expect(first).toBeLessThan(answer.length)
  }
})

test('what may still go on is no opening yet', () => {
  for (const text of [
    '',
    'Saved',
    'Saved.',
    'Saved.\n',
    'Saved.\nAnd',
    '## Result\n\n',
    'It is 1.',
  ])
    expect(opening(text)).toBe('')
  expect(opening('Draft saved. Nothing sent.')).toBe('')
  // A number may still turn out to belong to the sentence before it.
  expect(opening('Draft saved. Nothing sent. 2')).toBe('')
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
