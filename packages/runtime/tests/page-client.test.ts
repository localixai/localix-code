/**
 * The page client as a host composes it: with a folder it starts in that folder as before (the
 * phone, Chrome); with none it reads and watches nothing and attaches nothing, until a folder is
 * chosen on the same connection; and a connection through the relay that ended for want of a
 * fresh token is made again once the host says one came (`hostEvent`), not before.
 */
import { describe, expect, test } from 'bun:test'

import type { HostMessage, ViewId } from '@localix-code/contracts'
import { viewId } from '@localix-code/contracts'
import type { Transport, TransportListener } from '@localix-ai/localixd-sdk'

import { createPageClient } from '../src/loopback/client.ts'
import { pageIntents } from '../src/loopback/intents.ts'

const VIEW = viewId('page') as ViewId
const quiet = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
}
const turns = async (n = 20) => {
  for (let turn = 0; turn < n; turn += 1) await new Promise((done) => setTimeout(done, 0))
}

/** A transport that ends as soon as `initialize` is sent, with `reason`. */
function endingTransport(reason: unknown): Transport {
  let heard: TransportListener | null = null
  return {
    start: (listener) => {
      heard = listener
    },
    send: () => queueMicrotask(() => heard?.end(reason)),
    close: () => undefined,
  }
}

function client(folder: string | undefined, connect: () => Promise<Transport>) {
  const posted: HostMessage[] = []
  const page = createPageClient({
    post: (message) => posted.push(message),
    connect,
    // The longest first wait: a reconnection never comes within a test's turns by chance.
    chance: () => 0.999,
    ...(folder === undefined ? {} : { folder }),
    client: { name: 'test', title: 'Test', version: '0' },
    view: VIEW,
    answers: (parts) =>
      pageIntents(
        { ...parts, post: (m) => posted.push(m), copy: () => Promise.resolve(), log: quiet },
        VIEW,
      ),
    readers: () => ({ log: () => undefined }),
    daemonActions: ['retry'],
    log: quiet,
  })
  page.act({ type: 'ready' })
  return { page, posted, text: () => JSON.stringify(posted) }
}

const never = () => new Promise<Transport>(() => undefined)

describe('the page client', () => {
  test('with a folder, new chats start in it as before', async () => {
    const { text } = client('/work/app', never)
    await turns()
    expect(text()).toContain('"path":"/work/app"')
  })

  test('with none, nothing is attached from anywhere, and a folder chosen later is used', async () => {
    const { page, posted, text } = client(undefined, never)
    await turns()
    expect(text()).not.toContain('"path":')
    page.act({ type: 'mentions', query: 1, text: '', scope: null })
    await turns()
    expect(posted.at(-1)).toEqual({
      type: 'mentions',
      query: 1,
      results: [],
      crumbs: [],
      partial: false,
    })
    page.setFolder('/work/site')
    await turns()
    expect(text()).toContain('"path":"/work/site"')
  })

  test('a relay connection refused for its token is made again only once a fresh one came', async () => {
    let connects = 0
    const end = { kind: 'authentication', detail: 'closed 4401', retryAfter: null }
    const { page, text } = client(undefined, () => {
      connects += 1
      return Promise.resolve(endingTransport(end))
    })
    await turns(40)
    expect(connects).toBe(1)
    expect(text()).toContain('Refreshing connection…')
    page.hostEvent({ kind: 'presence', shown: true, online: true, away: 0, moved: true })
    await turns(40)
    expect(connects).toBe(1)
    page.hostEvent({ kind: 'token' })
    await turns(40)
    expect(connects).toBe(2)
    await page.close()
  })

  test('closed while a reconnection waits for its timer, it never connects again', async () => {
    let connects = 0
    const end = { kind: 'transient', detail: 'closed 1006', retryAfter: null }
    const { page, text } = client(undefined, () => {
      connects += 1
      return Promise.resolve(endingTransport(end))
    })
    await turns(40)
    expect(connects).toBe(1)
    expect(text()).toContain('connecting again')
    await page.close()
    // Past the longest first wait (half a second): nothing more was tried.
    await new Promise((done) => setTimeout(done, 700))
    expect(connects).toBe(1)
  })
})

test('a host with a daemon of its own starts it by that, and tells what it looks for', async () => {
  const posted: HostMessage[] = []
  let starts = 0
  let end: (() => void) | null = null
  const page = createPageClient({
    post: (message) => posted.push(message),
    daemon: ({ feed }) => ({
      start: async () => {
        starts += 1
        end = () => feed({ kind: 'missing', searched: ['/usr/local/bin/localixd'] })
      },
      stop: async () => undefined,
      dispose: async () => undefined,
    }),
    client: { name: 'test', title: 'Test', version: '0' },
    view: VIEW,
    answers: (parts) =>
      pageIntents(
        {
          ...parts,
          post: (m) => posted.push(m),
          copy: () => Promise.resolve(),
          log: quiet,
          readers: {},
        },
        VIEW,
      ),
    readers: () => ({ log: () => undefined }),
    daemonActions: ['retry', 'install'],
    log: quiet,
  })
  page.act({ type: 'ready' })
  expect(starts).toBe(1)
  ;(end as (() => void) | null)?.()
  expect(JSON.stringify(posted)).toContain('localixd is not installed')
  page.hostEvent({ kind: 'retry' })
  expect(starts).toBe(2)
  await page.close()
})
