/**
 * The phone's daemons: several kept at once, one of them current, chosen, edited, added and
 * removed, each with its projects (the folder open now first, then the others it opened, newest
 * first); what an older version kept (one daemon, no list) is read as a list of one.
 */
import { describe, expect, test } from 'bun:test'

import {
  addConnection,
  chooseConnection,
  openProject,
  readConnections,
  removeConnection,
  replaceConnection,
} from '../src/connections.ts'
import type { Shelf } from '../src/settings.ts'

function shelf(start: Record<string, string> = {}): Shelf & { readonly kept: Map<string, string> } {
  const kept = new Map(Object.entries(start))
  return {
    kept,
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, value),
  }
}

const phone = { name: 'This phone', port: 7787, token: 'lxd_a', folder: '/root' }
const mac = { name: 'Mac', port: 7799, token: 'lxd_b', folder: '/Users/me' }

describe('connections', () => {
  test('nothing kept reads as no connection', () => {
    expect(readConnections(shelf())).toEqual({ current: null, all: [] })
  })

  test('the first added is current; a second added becomes current, the first stays', () => {
    const s = shelf()
    const first = addConnection(s, phone)
    expect(readConnections(s).current).toEqual(first)
    const second = addConnection(s, mac)
    const read = readConnections(s)
    expect(read.current).toEqual(second)
    expect(read.all.map((c) => c.name)).toEqual(['This phone', 'Mac'])
    expect(first.id).not.toBe(second.id)
  })

  test('choosing makes another current; an unknown id changes nothing', () => {
    const s = shelf()
    const first = addConnection(s, phone)
    addConnection(s, mac)
    chooseConnection(s, first.id)
    expect(readConnections(s).current?.id).toBe(first.id)
    chooseConnection(s, 'nobody')
    expect(readConnections(s).current?.id).toBe(first.id)
  })

  test('replacing keeps its id and place', () => {
    const s = shelf()
    const first = addConnection(s, phone)
    addConnection(s, mac)
    replaceConnection(s, { ...first, folder: '/root/work' })
    const read = readConnections(s)
    expect(read.all[0]).toEqual({ ...first, folder: '/root/work' })
    expect(read.all).toHaveLength(2)
  })

  test('removing the current makes the first left current; removing the last leaves none', () => {
    const s = shelf()
    const first = addConnection(s, phone)
    const second = addConnection(s, mac)
    removeConnection(s, second.id)
    expect(readConnections(s).current?.id).toBe(first.id)
    removeConnection(s, first.id)
    expect(readConnections(s)).toEqual({ current: null, all: [] })
  })

  test('what an older version kept, one daemon, reads as a list of one', () => {
    const s = shelf({
      'localix.mobile.daemon': JSON.stringify({ port: 7787, token: 'lxd_a', folder: '/root' }),
    })
    const read = readConnections(s)
    expect(read.all).toHaveLength(1)
    expect(read.current).toMatchObject({ name: '127.0.0.1:7787', port: 7787, token: 'lxd_a' })
  })

  test('a kept list that no longer reads is no connection, not a crash', () => {
    expect(readConnections(shelf({ 'localix.mobile.daemons': '{' }))).toEqual({
      current: null,
      all: [],
    })
  })
})

describe('projects', () => {
  test('opening a project makes its server current with that folder; another keeps its own', () => {
    const kept = shelf()
    const first = addConnection(kept, phone)
    const second = addConnection(kept, mac)
    openProject(kept, first.id, '/root/shop')
    const { all, current } = readConnections(kept)
    expect(current?.id).toBe(first.id)
    expect(current?.folder).toBe('/root/shop')
    expect(all.find((each) => each.id === second.id)?.folder).toBe('/Users/me')
  })

  test("an older version's own list of projects is let go: localixd keeps the list", () => {
    const raw = JSON.stringify({
      current: 'a',
      all: [{ id: 'a', ...phone, projects: ['/root/x'] }],
    })
    const kept = shelf({ 'localix.mobile.daemons': raw })
    openProject(kept, 'a', '/root/x')
    expect(kept.getItem('localix.mobile.daemons')).not.toContain('projects')
    expect(readConnections(kept).current?.folder).toBe('/root/x')
  })
})
