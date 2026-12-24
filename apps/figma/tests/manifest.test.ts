/**
 * What the plugin may reach, as Figma holds it to: localixd's own port on this computer and nothing
 * else, by the name Figma's rules take, said why; and a pairing that may work in projects and no more.
 */
import { LOCAL_ADDRESS } from '@localix-code/transport-relay'
import { expect, test } from 'bun:test'

import manifest from '../manifest.json'
import { FAILURES, PAIR_COMMAND } from '../src/page/words.ts'

test('the one address allowed is the port localixd takes a page’s stream on', () => {
  const { port } = new URL(LOCAL_ADDRESS)
  expect(manifest.networkAccess.allowedDomains).toEqual([`ws://localhost:${port}`])
  expect(manifest.networkAccess.reasoning).not.toBe('')
  expect(manifest.documentAccess).toBe('dynamic-page')
})

test('the command asks for the profile that works in projects, never the owner’s', () => {
  expect(PAIR_COMMAND).toBe('localixd devices add --profile work')
  expect(Object.values(FAILURES).every((words) => words.endsWith('.'))).toBe(true)
})
