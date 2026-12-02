/**
 * The composer's text at the caret: mention and command triggers, command filtering, and the
 * text after a command is picked or a mention accepted.
 */
import { expect, test } from 'bun:test'

import type { CommandView } from '@localix-code/contracts'

import {
  dropToken,
  filterCommands,
  findTrigger,
  pickCommand,
  withMention,
} from '../src/lib/composer-text.ts'

const command = (name: string, description = ''): CommandView => ({
  name,
  description,
  hint: null,
  skill: false,
})
const COMMANDS = [
  command('review', 'Review changes'),
  command('compact'),
  command('preview', 'Show it'),
  command('init', 'Write a review guide'),
]

test('a mention starts at an @ after a space or at the start', () => {
  expect(findTrigger('look at @src/ap', 15)).toEqual({
    trigger: 'mention',
    query: 'src/ap',
    start: 8,
    end: 15,
  })
  expect(findTrigger('@', 1)).toEqual({ trigger: 'mention', query: '', start: 0, end: 1 })
  expect(findTrigger('mail me@host', 12)).toBeNull()
})

test('a command only as the first token', () => {
  expect(findTrigger('/rev', 4)).toEqual({ trigger: 'command', query: 'rev', start: 0, end: 4 })
  expect(findTrigger('  /rev', 6)?.trigger).toBe('command')
  expect(findTrigger('run /rev', 8)).toBeNull()
  expect(findTrigger('/review now', 11)).toBeNull()
})

test('commands rank by prefix, then name, then description', () => {
  expect(filterCommands(COMMANDS, 'rev').map((c) => c.name)).toEqual(['review', 'preview', 'init'])
  expect(filterCommands(COMMANDS, '')).toBe(COMMANDS)
  expect(filterCommands(COMMANDS, 'zzz')).toEqual([])
})

test('picking a command replaces the typed token and puts the caret after it', () => {
  const trigger = findTrigger('/re and more', 3)
  if (!trigger) throw new Error('no trigger')
  expect(pickCommand('/re and more', trigger, command('review'))).toEqual({
    text: '/review  and more',
    caret: 8,
  })
})

function accept(text: string, caret: number) {
  const trigger = findTrigger(text, caret)
  if (!trigger) throw new Error('no trigger')
  return dropToken(text, trigger)
}

test('accepting a mention takes the typed @query away, and one doubled space with it', () => {
  expect(accept('see @ap', 7)).toEqual({ text: 'see ', caret: 4 })
  expect(accept('see @ap now', 7)).toEqual({ text: 'see now', caret: 4 })
  expect(accept('@', 1)).toEqual({ text: '', caret: 0 })
  expect(accept('a @b\nc', 4)).toEqual({ text: 'a \nc', caret: 2 })
})

test('the + menu writes @ at the caret, after a space when it follows a word', () => {
  expect(withMention('', 0)).toEqual({ text: '@', caret: 1 })
  expect(withMention('see', 3)).toEqual({ text: 'see @', caret: 5 })
  expect(withMention('see  x', 4)).toEqual({ text: 'see @ x', caret: 5 })
})
