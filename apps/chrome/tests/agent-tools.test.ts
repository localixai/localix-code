/**
 * The panel's tools for the agent: one `acp` server named `browser` with an id of its own panel,
 * serving the window tool alone.
 */
import { describe, expect, test } from 'bun:test'

import type { WindowHost } from '@localix-code/runtime'
import { respond } from '@localix-code/runtime'

import { agentTools } from '../src/panel/agent-tools.ts'

const hands: WindowHost = {
  kinds: ['browser'],
  description: 'The browser.',
  state: () => [],
  tabs: () => [],
  acts: { open: async (input) => `Opened ${String(input['url'])}.` },
}

describe('the tools the panel serves the agent', () => {
  test('one acp server named browser, its id the panel’s own', () => {
    const { server } = agentTools(hands, () => 'p1')
    expect(server).toEqual({ type: 'acp', name: 'browser', serverId: 'chrome-p1' })
  })

  test('the window tool alone; another name is refused for the agent to read', async () => {
    const { tools } = agentTools(hands, () => 'p1')
    expect(await respond(tools, 'tools/list', {})).toMatchObject({
      result: { tools: [{ name: 'window' }] },
    })
    const opened = await respond(tools, 'tools/call', {
      name: 'window',
      arguments: { action: 'open', kind: 'browser', url: 'https://example.com' },
    })
    expect(opened).toMatchObject({
      result: { content: [{ text: 'Opened https://example.com.' }], isError: false },
    })
    expect(await tools.call('bash', {})).toMatchObject({ isError: true })
  })
})
