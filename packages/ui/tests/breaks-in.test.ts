/** What is said while the agent works or speaks: when it gives way, and what the next message is. */
import { expect, test } from 'bun:test'

import { breaksSoFar, brokeIn } from '../src/voice/breaks-in.ts'

test('the first word hushes the answer, and a few end the work', () => {
  expect(breaksSoFar('открой', '')).toBe('hush')
  expect(breaksSoFar('открой другой', '')).toBe('hush')
  expect(breaksSoFar('открой другой файл', '')).toBe('end')
  expect(breaksSoFar('ну ладно, открой', '')).toBe('hush')
  expect(breaksSoFar('ага', '')).toBe('nothing')
})

test('what may still be a command of the window waits for its end', () => {
  expect(breaksSoFar('go back to', '')).toBe('nothing')
  expect(breaksSoFar('go back to the other file', '')).toBe('end')
})

test('the answer itself, back from the speakers, is nobody’s word', () => {
  const answer = 'The branch is ready. Shall I delete the old one?'
  expect(breaksSoFar('the branch is ready', answer)).toBe('nothing')
  expect(brokeIn('shall I delete', answer)).toBeNull()
  expect(brokeIn('yes, delete it', answer)).toEqual({ next: 'yes, delete it' })
})

test('a stop is no message, and what comes after it is', () => {
  expect(brokeIn('стоп', '')).toEqual({ next: '' })
  expect(brokeIn('Стоп, возьми другой файл', '')).toEqual({ next: 'возьми другой файл' })
  expect(brokeIn('спасибо', '')).toBeNull()
})
