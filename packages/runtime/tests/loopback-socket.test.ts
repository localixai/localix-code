/**
 * The way to localixd's loopback port: the token is traded for a ticket with the header a page
 * may set, the socket opens with the ticket, frames are the SDK's messages each way, and every
 * failure reads as words the person can act on.
 */
import { describe, expect, test } from 'bun:test'
import type { TransportListener } from '@localix-ai/localixd-sdk'

import type { Net, SocketEvents } from '../src/loopback/socket.ts'
import { connectDaemon, ticketFor } from '../src/loopback/socket.ts'

const SETTINGS = { port: 7787, token: 'tok' }
const ORIGIN = 'http://tauri.localhost'

interface FakeSocket {
  url: string
  events: SocketEvents
  sent: string[]
  closed: { code: number; reason: string } | null
}

function fakeNet(answer: () => Promise<Response>): Net & {
  readonly sockets: FakeSocket[]
  readonly asked: { url: string; init: RequestInit }[]
} {
  const sockets: FakeSocket[] = []
  const asked: { url: string; init: RequestInit }[] = []
  return {
    sockets,
    asked,
    fetch: (url, init) => {
      asked.push({ url, init })
      return answer()
    },
    socket: (url, events) => {
      const made: FakeSocket = { url, events, sent: [], closed: null }
      sockets.push(made)
      return {
        send: (text) => void made.sent.push(text),
        close: (code, reason) => {
          made.closed = { code, reason }
        },
      }
    },
  }
}

/** Lets the ticket's request and its body settle. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

const ticketAnswer = () =>
  Promise.resolve(new Response(JSON.stringify({ ticket: 'a+b/c', expires_in: 30 })))

function listener(): TransportListener & { readonly heard: unknown[] } {
  const heard: unknown[] = []
  return {
    heard,
    message: (text) => void heard.push(text),
    value: (value) => void heard.push(value),
    end: (reason) => void heard.push({ end: reason }),
  }
}

describe('ticketFor', () => {
  test('posts the token as a bearer header to the loopback port', async () => {
    const net = fakeNet(ticketAnswer)
    expect(await ticketFor(SETTINGS, net, ORIGIN)).toBe('a+b/c')
    expect(net.asked[0]?.url).toBe('http://127.0.0.1:7787/ticket')
    expect(net.asked[0]?.init.method).toBe('POST')
    expect(net.asked[0]?.init.headers).toEqual({ Authorization: 'Bearer tok' })
  })

  test('a refusal says what the daemon said', async () => {
    const net = fakeNet(() => Promise.resolve(new Response('unknown token', { status: 401 })))
    expect(ticketFor(SETTINGS, net, ORIGIN)).rejects.toThrow(/did not take the token: unknown/)
  })

  test('no answer names the port and the origin to allow', async () => {
    const net = fakeNet(() => Promise.reject(new TypeError('Failed to fetch')))
    expect(ticketFor(SETTINGS, net, ORIGIN)).rejects.toThrow(
      /allowed_origins lists "http:\/\/tauri/,
    )
  })
})

/** What the person reads when the daemon answers so; 'a ticket' when one was had. */
const wordsOf = async (answer: () => Promise<Response>): Promise<string> =>
  ticketFor(SETTINGS, fakeNet(answer), ORIGIN).then(
    () => 'a ticket',
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  )

const status =
  (code: number, body = '') =>
  () =>
    Promise.resolve(new Response(body, { status: code }))

const noTicket = () => Promise.resolve(Response.json({ ticket: '' }))

describe('why no ticket was had', () => {
  test('a 401 is the token, said as the daemon says it or by its status', async () => {
    expect(await wordsOf(status(401))).toBe(
      'localixd on 127.0.0.1:7787 did not take the token: HTTP 401.',
    )
  })

  test('a 403 is this client refused', async () => {
    expect(await wordsOf(status(403, 'revoked'))).toBe(
      'localixd on 127.0.0.1:7787 refused this client: revoked.',
    )
  })

  test('any other answer, or one with no ticket, is the daemon answering otherwise', async () => {
    expect(await wordsOf(status(500))).toBe('localixd on 127.0.0.1:7787 answered 500: HTTP 500.')
    expect(await wordsOf(noTicket)).toBe('localixd on 127.0.0.1:7787 answered no ticket.')
    expect(await wordsOf(() => Promise.resolve(new Response('<html>')))).toBe(
      'localixd on 127.0.0.1:7787 answered invalid JSON.',
    )
  })
})

describe('connectDaemon', () => {
  test('opens the socket with the ticket and carries frames both ways', async () => {
    const net = fakeNet(ticketAnswer)
    const connecting = connectDaemon(SETTINGS, net, ORIGIN)
    await settled()
    const socket = net.sockets[0]
    expect(socket?.url).toBe('ws://127.0.0.1:7787/acp?ticket=a%2Bb%2Fc')
    socket?.events.open()
    socket?.events.message('{"early":1}')
    const transport = await connecting
    const heard = listener()
    transport.start(heard)
    socket?.events.message('{"jsonrpc":"2.0"}')
    socket?.events.message(new ArrayBuffer(2))
    transport.send('{"id":1}')
    expect(socket?.sent).toEqual(['{"id":1}'])
    socket?.events.close(1000, '')
    transport.send('{"id":2}')
    expect(socket?.sent).toEqual(['{"id":1}'])
    expect(heard.heard).toEqual([
      '{"early":1}',
      '{"jsonrpc":"2.0"}',
      { end: { clean: true, words: 'the socket closed (1000)' } },
    ])
  })

  test('a socket closed before it opened is a refusal with its reason', async () => {
    const net = fakeNet(ticketAnswer)
    const connecting = connectDaemon(SETTINGS, net, ORIGIN)
    await settled()
    net.sockets[0]?.events.close(1006, '')
    expect(connecting).rejects.toThrow(/did not open the chat: the socket closed \(1006\)/)
  })

  test('closing from this side asks for a normal closure and ends the transport at once', async () => {
    const net = fakeNet(ticketAnswer)
    const connecting = connectDaemon(SETTINGS, net, ORIGIN)
    await settled()
    net.sockets[0]?.events.open()
    const transport = await connecting
    const heard = listener()
    transport.start(heard)
    transport.close()
    expect(net.sockets[0]?.closed).toEqual({ code: 1000, reason: 'closed by the app' })
    expect(heard.heard).toEqual([{ end: { clean: true, words: 'closed by the app' } }])
  })
})
