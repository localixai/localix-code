/**
 * An agent a person adds by its command: the line they typed read into the words a program is
 * started with, as a shell would split it without running anything, and the id its name gives.
 */
import { expect, test } from 'bun:test'

import { commandWords, ownAgentId } from '../src/own-agent.ts'

/** The id as plain text, to compare with what is expected. */
const idOf = (name: string): string | null => ownAgentId(name)

test('a command splits at spaces, runs of them too', () => {
  expect(commandWords('llx acp')).toEqual(['llx', 'acp'])
  expect(commandWords('  my-agent   --acp  ')).toEqual(['my-agent', '--acp'])
})

test('quotes keep a word whole and are not part of it', () => {
  expect(commandWords(`"/Applications/My Agent/bin/agent" --mode 'read only'`)).toEqual([
    '/Applications/My Agent/bin/agent',
    '--mode',
    'read only',
  ])
  expect(commandWords(`agent --name="a b"`)).toEqual(['agent', '--name=a b'])
})

test('a backslash keeps the next character as it is', () => {
  expect(commandWords(String.raw`agent a\ b \"q\"`)).toEqual(['agent', 'a b', '"q"'])
})

test('an empty line or an unclosed quote is no command', () => {
  expect(commandWords('   ')).toBeNull()
  expect(commandWords(`agent "open`)).toBeNull()
})

test('nothing of a shell is run: what looks like one is a word', () => {
  expect(commandWords('agent $HOME `x` ; rm')).toEqual(['agent', '$HOME', '`x`', ';', 'rm'])
})

test('the id is the name in lowercase letters, digits and dashes, starting with a letter', () => {
  expect(idOf('Localix CLI')).toBe('localix-cli')
  expect(idOf('  My   Agent 2 ')).toBe('my-agent-2')
  expect(idOf('Agent_X.v2')).toBe('agent-x-v2')
  expect(idOf('2 fast')).toBe('agent-2-fast')
  expect(idOf('Ünïcode')).toBe('unicode')
})

test('a name with no letter or digit gives no id', () => {
  expect(idOf('!!!')).toBeNull()
  expect(idOf('')).toBeNull()
})
