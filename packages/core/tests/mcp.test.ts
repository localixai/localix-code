/**
 * The MCP servers the host sets (`mcp` event): none by default, and once set, sent in every
 * `session/new`, `session/resume` of an opened chat and `session/resume` of a chat read apart for
 * a handed-over prompt; a read declares none this client serves itself (`acp`), since declaring
 * one takes over the chat's tools from the client that serves them. A list set later reaches only
 * the sessions requested after it.
 */
import { describe, expect, test } from 'bun:test'

import type { McpServer } from '@localix-ai/localixd-sdk'
import { promptKey } from '@localix-code/contracts'

import { Driver, must, SID } from './support/driver.ts'
import { NEW_RESULT, RESUME_RESULT } from './support/fixtures.ts'

const STUDIO: McpServer = {
  type: 'http',
  name: 'studio',
  url: 'http://127.0.0.1:4821/mcp',
  headers: [{ name: 'Authorization', value: 'Bearer t0k3n' }],
}

const OTHER = 'chat-2'

function withFolder(driver: Driver): Driver {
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
  return driver
}

const newChat = (driver: Driver): void =>
  void driver.intent({ type: 'session.new', harness: null, cwd: null, prompt: null, model: null })

describe('the host sets no servers', () => {
  test('a new chat and an opened one are sent an empty list', () => {
    const driver = withFolder(new Driver().ready())
    newChat(driver)
    expect(driver.last('session/new')?.params?.['mcpServers']).toEqual([])
    driver.intent({ type: 'session.open', id: SID })
    expect(driver.last('session/resume')?.params?.['mcpServers']).toEqual([])
  })
})

describe('the host sets servers', () => {
  test('a new chat is made with them', () => {
    const driver = withFolder(new Driver().ready())
    driver.event({ kind: 'mcp', servers: [STUDIO] })
    newChat(driver)
    expect(driver.last('session/new')?.params?.['mcpServers']).toEqual([STUDIO])
  })

  test('a chat opened is resumed with them', () => {
    const driver = new Driver().ready()
    driver.event({ kind: 'mcp', servers: [STUDIO] })
    driver.intent({ type: 'session.open', id: SID })
    expect(driver.last('session/resume')?.params?.['mcpServers']).toEqual([STUDIO])
  })

  test('a chat read apart for a handed-over prompt is resumed with them, but its own', () => {
    const driver = new Driver().ready()
    const window: McpServer = { type: 'acp', name: 'window', serverId: 'window' }
    driver.event({ kind: 'mcp', servers: [window, STUDIO] })
    driver.intent({ type: 'session.open', id: SID })
    driver.answer('session/resume', RESUME_RESULT)
    driver.line({
      jsonrpc: '2.0',
      method: '_ai.localix/sessions/changed',
      params: {
        op: 'created',
        sessionId: OTHER,
        session: {
          sessionId: OTHER,
          cwd: '/w',
          updatedAt: '2026-11-29T12:00:00.000Z',
          _meta: { 'ai.localix/turn': { state: 'idle' }, 'ai.localix/origin': 'made' },
        },
        cursor: 'Lm2pQ7xR4vNa:13',
      },
    })
    const part = { kind: 'context' as const, source: 'session' as const, label: 'Earlier chat' }
    driver.intent({
      type: 'prompt',
      session: SID,
      key: must(promptKey('k1')),
      parts: [{ ...part, text: '', ref: OTHER }],
    })
    expect(driver.last('session/resume')?.params).toMatchObject({
      sessionId: OTHER,
      mcpServers: [STUDIO],
    })
  })

  test('a list set later replaces the first and reaches only later sessions', () => {
    const driver = withFolder(new Driver().ready())
    driver.event({ kind: 'mcp', servers: [STUDIO] })
    newChat(driver)
    driver.answer('session/new', NEW_RESULT)
    driver.event({ kind: 'mcp', servers: [] })
    expect(driver.last('session/new')?.params?.['mcpServers']).toEqual([STUDIO])
    newChat(driver)
    expect(driver.last('session/new')?.params?.['mcpServers']).toEqual([])
  })
})

describe('a server this client serves itself (`acp`) is each chat’s own', () => {
  const WINDOW: McpServer = { type: 'acp', name: 'window', serverId: 'window' }

  test('a chat opened declares it under its own id', () => {
    const driver = new Driver().ready()
    driver.event({ kind: 'mcp', servers: [WINDOW] })
    driver.intent({ type: 'session.open', id: SID })
    expect(driver.last('session/resume')?.params?.['mcpServers']).toEqual([
      { ...WINDOW, serverId: `window/${SID}` },
    ])
  })

  test('a new chat declares it under a key, and the host is told the chat it became', () => {
    const driver = withFolder(new Driver().ready())
    driver.event({ kind: 'mcp', servers: [WINDOW, STUDIO] })
    newChat(driver)
    const sent = (driver.last('session/new')?.params?.['mcpServers'] ?? []) as McpServer[]
    expect(sent[1]).toEqual(STUDIO)
    const key = (sent[0] as { serverId: string }).serverId.replace('window/', '')
    expect(key).toMatch(/^new-\d+$/)
    driver.answer('session/new', NEW_RESULT)
    expect(driver.of('served').map((effect) => ({ ...effect }))).toEqual([
      { kind: 'served', key, chat: NEW_RESULT.sessionId } as never,
    ])
  })

  test('a host serving none of its own is told nothing', () => {
    const driver = withFolder(new Driver().ready())
    driver.event({ kind: 'mcp', servers: [STUDIO] })
    newChat(driver)
    driver.answer('session/new', NEW_RESULT)
    expect(driver.of('served')).toEqual([])
  })
})
