/**
 * The page hub: core posts only to ready pages, host posts waiting for `ready` (even before the
 * page exists) and sent after the core's snapshot.
 */
import { describe, expect, test } from 'bun:test'

import type { HostMessage, ViewId } from '@localix-code/contracts'
import { viewId } from '@localix-code/contracts'

import { ViewHub } from '../src/webview/view-hub.ts'

function id(raw: string): ViewId {
  const made = viewId(raw)
  if (made === null) throw new Error('view id')
  return made
}

describe('ViewHub', () => {
  const route: HostMessage = { type: 'route', route: { kind: 'home' } }
  const ops: HostMessage = { type: 'ops', ops: [] }

  test('core posts reach only ready pages; host posts wait and follow the snapshot', () => {
    const hub = new ViewHub()
    const got: HostMessage[] = []
    hub.add(id('a'), { post: (message) => got.push(message) })
    hub.postFromCore(null, ops)
    hub.postFromHost(id('a'), route)
    expect(got).toEqual([])
    hub.markReady(id('a'), () => hub.postFromCore(id('a'), ops))
    expect(got).toEqual([ops, route])
  })

  test('a host post to a page not yet created waits for it', () => {
    const hub = new ViewHub()
    const got: HostMessage[] = []
    hub.postFromHost(id('sidebar'), { type: 'focus' })
    hub.add(id('sidebar'), { post: (message) => got.push(message) })
    hub.markReady(id('sidebar'), () => undefined)
    expect(got).toEqual([{ type: 'focus' }])
  })

  test('a post to one page skips the others; a removed page gets nothing', () => {
    const hub = new ViewHub()
    const a: HostMessage[] = []
    const b: HostMessage[] = []
    hub.add(id('a'), { post: (message) => a.push(message) })
    hub.add(id('b'), { post: (message) => b.push(message) })
    hub.markReady(id('a'), () => undefined)
    hub.markReady(id('b'), () => undefined)
    hub.postFromCore(id('b'), ops)
    hub.remove(id('b'))
    hub.postFromCore(null, ops)
    expect(a).toEqual([ops])
    expect(b).toEqual([ops])
  })

  test('removing a view drops early host posts queued before it existed', () => {
    const hub = new ViewHub()
    const got: HostMessage[] = []
    hub.postFromHost(id('panel-1'), route)
    hub.remove(id('panel-1'))
    hub.add(id('panel-1'), { post: (message) => got.push(message) })
    hub.markReady(id('panel-1'), () => undefined)
    expect(got).toEqual([])
  })
})
