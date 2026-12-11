/**
 * What a page over the loopback port answers itself: its `ready` opens its view in the core, a
 * pick answers none (a page has no picker of its own), a link is answered as text, a problem's
 * `retry` asks the core to connect again and the other actions do what the page gave, nothing
 * otherwise; a chip that names something of localixd's machine shows nothing unless the page
 * shows it its own way (`own`).
 */
import { describe, expect, test } from 'bun:test'

import type { HostMessage, ViewId } from '@localix-code/contracts'
import { viewId } from '@localix-code/contracts'
import type { PageParts } from '../src/loopback/client.ts'
import type { PageActions } from '../src/loopback/intents.ts'
import { pageActions, pageIntents } from '../src/loopback/intents.ts'

const VIEW = viewId('page') as ViewId

type HostEvent = Parameters<PageParts['feed']>[0]

const quiet = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
}

function harness(actions?: PageActions) {
  const fed: HostEvent[] = []
  const posted: HostMessage[] = []
  const intents = pageIntents(
    {
      feed: (event) => fed.push(event),
      request: () => Promise.reject(new Error('no daemon in this test')),
      folder: () => '/root',
      post: (message) => posted.push(message),
      copy: () => Promise.resolve(),
      log: quiet,
      ...(actions ? { actions } : {}),
    },
    VIEW,
  )
  return { intents, fed, posted }
}

describe('pageIntents', () => {
  test('ready opens the page’s view in the core', () => {
    const { intents, fed } = harness()
    intents.ready(VIEW, { type: 'ready' })
    expect(fed).toEqual([{ kind: 'view.opened', view: VIEW, route: null }])
  })

  test('a pick answers none', () => {
    const { intents, posted } = harness()
    intents.pick(VIEW, { type: 'pick', request: 7, what: 'folder', session: null, option: null })
    expect(posted).toEqual([{ type: 'picked', request: 7, value: null }])
  })

  test('links are answered as text, never as files', () => {
    const { intents, posted } = harness()
    intents.links(VIEW, { type: 'links', base: null, candidates: ['a.ts'] })
    expect(posted).toEqual([
      {
        type: 'links',
        base: null,
        hits: [{ text: 'a.ts', path: null, lines: null, folder: false }],
      },
    ])
  })

  test('retry connects again; an action the page does not do does nothing', () => {
    const { intents, fed, posted } = harness()
    intents.daemon?.(VIEW, { type: 'daemon', action: 'retry' })
    intents.daemon?.(VIEW, { type: 'daemon', action: 'settings' })
    expect(fed).toEqual([{ kind: 'retry' }])
    expect(posted).toEqual([])
    expect(pageActions()).toEqual(['retry'])
  })

  test('an action the page gives is done, and drawn', () => {
    let opened = 0
    const { intents } = harness({ settings: () => (opened += 1) })
    intents.daemon?.(VIEW, { type: 'daemon', action: 'settings' })
    expect(opened).toBe(1)
    expect(pageActions({ settings: () => undefined })).toEqual(['retry', 'settings'])
  })

  test('a chip of a file on localixd’s machine shows nothing in the browser', () => {
    const { intents, fed, posted } = harness()
    intents['ref.show']?.(VIEW, {
      type: 'ref.show',
      ref: { kind: 'file', path: '/root/a.ts', lines: null },
    })
    expect(fed).toEqual([])
    expect(posted).toEqual([])
  })
})
