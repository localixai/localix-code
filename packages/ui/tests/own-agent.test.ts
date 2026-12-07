/**
 * The form that adds an agent the registry does not list: what it sends for what was typed, and
 * what it says instead when it may not send.
 */
import { expect, test } from 'bun:test'

import type { HarnessView } from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'

import { checkOwnAgent } from '../src/home/own-agent-check.ts'

const id = (raw: string) =>
  harnessId(raw) ??
  (() => {
    throw new Error(raw)
  })()

const here: readonly HarnessView[] = [
  {
    id: id('example-agent'),
    name: 'Example Agent',
    state: 'ready',
    icon: null,
    source: 'installed',
    removable: true,
    signIn: [],
  },
]

test('a name and a command give the intent that adds it', () => {
  expect(checkOwnAgent(' Localix CLI ', '"/opt/my tools/llx" acp', here, false)).toEqual({
    intent: {
      type: 'agent.define',
      id: id('localix-cli'),
      name: 'Localix CLI',
      argv: ['/opt/my tools/llx', 'acp'],
    },
    why: null,
  })
})

test('an empty field says nothing yet and sends nothing', () => {
  expect(checkOwnAgent('', 'llx acp', here, false)).toEqual({ intent: null, why: null })
  expect(checkOwnAgent('Mine', '  ', here, false)).toEqual({ intent: null, why: null })
})

test('what cannot be added as typed is said', () => {
  expect(checkOwnAgent('!!!', 'x', here, false).why).toBe('The name needs a letter or a digit.')
  expect(checkOwnAgent('Mine', 'mine "acp', here, false).why).toBe(
    'A quote in the command is left open.',
  )
  expect(checkOwnAgent('Example Agent', 'mine', here, false).why).toBe(
    'An agent with the id example-agent is here already.',
  )
})

test('while another agent is installed nothing is sent, and nothing is wrong', () => {
  expect(checkOwnAgent('Mine', 'mine acp', here, true)).toEqual({ intent: null, why: null })
})
