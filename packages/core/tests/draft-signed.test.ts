/**
 * What a new chat offers after an agent signed in: its models are asked again as its accounts
 * change, so a picker open over the sign-in shows the new ones, and never twice for the same.
 */
import { expect, test } from 'bun:test'

import { Driver } from './support/driver.ts'

const HARNESS = { 'ai.localix/harness': { id: 'claude-acp', name: 'Claude' } }
const OFFERED = {
  configOptions: [
    {
      type: 'select',
      configId: 'model',
      category: 'model',
      name: 'Model',
      currentValue: 'claude-acp/fast',
      options: [
        {
          groupId: 'claude-acp',
          name: 'Claude',
          options: [{ name: 'Fast', value: 'claude-acp/fast' }],
          _meta: HARNESS,
        },
      ],
    },
  ],
  _meta: HARNESS,
}

test('an agent signed in to another account is asked what it offers now, once', () => {
  const driver = new Driver().ready()
  driver.event({
    kind: 'workspace',
    workspace: {
      folders: [{ name: 'w', path: '/w' }],
      problems: { errors: 0, warnings: 0 },
      changes: 0,
      git: null,
      gitKnown: true,
    },
  })
  driver.answer('session/options', OFFERED)
  const told = (state: string, ...labels: string[]) =>
    driver.line({
      jsonrpc: '2.0',
      method: 'auth/status_update',
      params: {
        state,
        accounts: labels.map((label) => ({ label, active: true })),
        _meta: { 'ai.localix/harness': { id: 'claude-acp' } },
      },
    })
  const asked = () => driver.sent().filter((each) => each.method === 'session/options').length
  told('unauthenticated')
  const before = asked()
  told('authenticated', 'OpenAI')
  expect(asked()).toBe(before + 1)
  told('authenticated', 'OpenAI')
  expect(asked()).toBe(before + 1)
  told('authenticated', 'OpenAI', 'Anthropic')
  expect(asked()).toBe(before + 2)
})
