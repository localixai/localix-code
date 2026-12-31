/**
 * A press asked for in any language: what is said round a control's name is learned from what the agent did with it, and nothing is
 * pressed by words that nobody has understood yet.
 */
import { expect, test } from 'bun:test'

import { pressNamed } from '../src/host/spot/app-named.ts'
import { meantIn, PressWords, roundOf } from '../src/host/spot/press-words.ts'
import { shell } from './support/desk-shell.ts'

const SAFARI = { id: 'com.apple.Safari', name: 'Safari' }
const NAMES = ['Сохранить', 'Не сохранять', 'Сохранить как', 'Отправить']

function storage() {
  const kept = new Map<string, string>()
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  }
}

test('the words round a name are known in any language, one without spaces too', () => {
  expect(roundOf('нажми Сохранить', 'Сохранить')).toBe('нажми …')
  expect(roundOf('Speichern drücken, bitte', 'Speichern')).toBe('… drücken bitte')
  expect(roundOf('点击保存', '保存')?.replaceAll(' ', '')).toBe('点击…')
  expect(roundOf('сохранить', 'Сохранить')).toBeNull()
  expect(roundOf('напиши им что я всё успею сохранить', 'Сохранить')).toBeNull()
  expect(roundOf('сохранитель экрана', 'Сохранить')).toBeNull()
  expect(roundOf('нажми', '')).toBeNull()
})

test('the longest name is meant, and of two alike none', () => {
  expect(meantIn('нажми сохранить как', NAMES)?.name).toBe('Сохранить как')
  expect(meantIn('сохранить или отправить', NAMES)).toBeNull()
  expect(meantIn('что нового', NAMES)).toBeNull()
})

test('a press is learned once the agent has begun so with two controls', () => {
  const words = new PressWords(storage())
  for (const name of ['Сохранить', 'Отправить']) {
    expect(words.meant(1, `нажми ${name}`, NAMES)).toBeNull()
    words.acted(1, name)()
  }
  expect(words.meant(1, 'нажми не сохранять', NAMES)).toBe('Не сохранять')
  // Other words round it are other words.
  expect(words.meant(1, 'не сохранить', NAMES)).toBeNull()
})

test('of one control alone, however often, nothing is learned of others', () => {
  const words = new PressWords(storage())
  for (let time = 0; time < 5; time += 1) {
    expect(words.meant(1, 'можно сохранить', NAMES)).toBeNull()
    words.acted(1, 'Сохранить')()
  }
  expect(words.meant(1, 'можно отправить', NAMES)).toBeNull()
})

test('nothing is learned where the agent did another thing, elsewhere, much later, or in vain', () => {
  let now = 0
  const words = new PressWords(storage(), () => now)
  const said = () => words.meant(1, 'не отправить', NAMES)
  for (const act of [
    () => words.acted(1, 'Сохранить')(),
    () => words.acted(1, null)(),
    () => words.acted(2, 'Отправить')(),
    // The person has said no to it, or it came to nothing.
    () => void words.acted(1, 'Отправить'),
    () => {
      now += 61_000
      words.acted(1, 'Отправить')()
    },
  ]) {
    said()
    act()
    words.acted(1, 'Отправить')()
    now += 61_000
    said()
    act()
    now += 61_000
  }
  expect(said()).toBeNull()
})

test('what cannot be read is as if nothing was kept', () => {
  const words = new PressWords({ getItem: () => '{"words":3', setItem: () => undefined })
  expect(words.meant(1, 'нажми отправить', NAMES)).toBeNull()
})

test('the window’s own control is pressed by them, the window read once', async () => {
  const at = shell()
  const words = new PressWords(storage())
  const says = (said: string, asks = false) =>
    pressNamed(at.port, () => words)(1, SAFARI, { names: [said], asks })
  for (const name of ['Send', 'Next']) {
    expect(await says(`нажми ${name.toLowerCase()}`)).toBeNull()
    words.acted(1, name)()
  }
  expect(at.of('act')).toEqual([])
  // As a question they ask for nothing.
  expect(await says('нажми send', true)).toBeNull()
  expect(at.of('act')).toEqual([])
  expect(await says('нажми send')).toBe('Send')
  expect(at.of('act')).toEqual([['act', { op: 'click', ref: 'e2', epoch: '1' }]])
  expect(at.of('outline')).toHaveLength(4)
})
