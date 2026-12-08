/**
 * What the browser's panel answers itself: the page's `ready` opens its view in the core, a pick
 * of a local file answers none (the browser has no file system of localixd's), a link is answered
 * as text, a problem's `retry` asks the core to connect again and `settings` does nothing (Chrome
 * starts localixd, so there is nothing to set),
 * and a chip that names something of localixd's machine shows nothing here. A pick (a folder, a
 * harness) answers none for now: the panel has no picker of its own yet.
 */
import { describe, expect, test } from 'bun:test'

import type { HostMessage, ViewId } from '@localix-code/contracts'
import { viewId } from '@localix-code/contracts'
import type { PageParts } from '@localix-code/runtime'

import { PANEL_DAEMON_ACTIONS, panelIntents } from '../src/panel/intents.ts'

const VIEW = viewId('panel') as ViewId

type HostEvent = Parameters<PageParts['feed']>[0]

const quiet = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
}

function harness() {
  const fed: HostEvent[] = []
  const posted: HostMessage[] = []
  const intents = panelIntents(
    {
      feed: (event) => fed.push(event),
      request: () => Promise.reject(new Error('no daemon in this test')),
      folder: () => '/root',
      post: (message) => posted.push(message),
      copy: () => Promise.resolve(),
      log: quiet,
    },
    VIEW,
  )
  return { intents, fed, posted }
}

describe('panelIntents', () => {
  test('ready opens the panel’s view in the core', () => {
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

  test('retry connects again; there are no settings to open', () => {
    const { intents, fed, posted } = harness()
    intents.daemon?.(VIEW, { type: 'daemon', action: 'retry' })
    intents.daemon?.(VIEW, { type: 'daemon', action: 'settings' })
    expect(fed).toEqual([{ kind: 'retry' }])
    expect(posted).toEqual([])
    expect(PANEL_DAEMON_ACTIONS).toEqual(['retry'])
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
