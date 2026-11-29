/**
 * The peer on lines from the daemon's protocol page: requests and notifications it sends, the
 * answers it gives, and lines that are no JSON-RPC at all.
 */
import { describe, expect, test } from 'bun:test'

import { createPeer, failure, notification, receive, request, result } from '../src/peer.ts'

describe('peer', () => {
  test('a request is encoded with the next id and remembered with its tag', () => {
    const sent = request(createPeer<string>(), 'initialize', { protocolVersion: 2 }, 'hello')
    expect(JSON.parse(sent.line)).toEqual({
      jsonrpc: '2.0',
      id: 0,
      method: 'initialize',
      params: { protocolVersion: 2 },
    })
    expect(sent.peer.pending.get(0)).toEqual({ method: 'initialize', tag: 'hello' })
    expect(sent.peer.next).toBe(1)
  })

  test('the daemon asking permission with a string id is a request', () => {
    const line =
      '{"jsonrpc":"2.0","id":"q-7","method":"elicitation/create","params":{"sessionId":"s","mode":"url"}}'
    expect(receive(createPeer(), line).message).toEqual({
      kind: 'request',
      id: 'q-7',
      method: 'elicitation/create',
      params: { sessionId: 's', mode: 'url' },
    })
  })

  test('a notification has no id', () => {
    const line =
      '{"jsonrpc":"2.0","method":"elicitation/complete","params":{"elicitationId":"sign-in-1"}}'
    expect(receive(createPeer(), line).message.kind).toBe('notification')
  })

  test('an error answer carries its code, message and data', () => {
    const sent = request(createPeer<null>(), 'initialize', {}, null)
    const line =
      '{"jsonrpc":"2.0","id":0,"error":{"code":-32022,"message":"Unsupported protocol version","data":{"requested":0,"supported":[1,2]}}}'
    expect(receive(sent.peer, line).message).toEqual({
      kind: 'error',
      id: 0,
      method: 'initialize',
      tag: null,
      error: {
        code: -32022,
        message: 'Unsupported protocol version',
        data: { requested: 0, supported: [1, 2] },
      },
    })
  })

  test('lines that are not JSON-RPC are invalid with a reason', () => {
    for (const line of ['nope', '[1,2]', '{"jsonrpc":"1.0","method":"x"}', '{"jsonrpc":"2.0"}']) {
      expect(receive(createPeer(), line).message.kind).toBe('invalid')
    }
  })

  test('answers and notifications are encoded as JSON-RPC 2.0', () => {
    expect(JSON.parse(result('q-7', { action: 'accept' }))).toEqual({
      jsonrpc: '2.0',
      id: 'q-7',
      result: { action: 'accept' },
    })
    expect(JSON.parse(notification('session/cancel', { sessionId: 's' }))).toEqual({
      jsonrpc: '2.0',
      method: 'session/cancel',
      params: { sessionId: 's' },
    })
    expect(
      JSON.parse(failure(3, { code: -32601, message: 'Method not found', data: undefined })),
    ).toEqual({
      jsonrpc: '2.0',
      id: 3,
      error: { code: -32601, message: 'Method not found' },
    })
  })
})
