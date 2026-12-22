/**
 * Where a window of a machine stands, from its address (the fragment's route, `#/machines/…`)
 * and the page's storage: the machine and project it last showed come back, under the keys the
 * shipped page has always kept them by (a person's open projects, tabs and layouts live under
 * them), and choosing another machine or project goes to an address that names it. A project
 * carries its own key, no project carries none, and a key this browser never minted is dropped,
 * the window starting where the machine starts. A browser cannot know the computer's home, so its
 * start is no project. An address in the old form (`?machine=…&project=…&chat=…`) is read once
 * and written in the new one.
 */
import { expect, test } from 'bun:test'

import { readRoute } from '@localix-code/contracts'

import type { Here } from '../src/host/machine-location.ts'
import { machineLocation } from '../src/host/machine-location.ts'

const MACHINES = [
  { id: 'm1', name: 'One', root: '/home/ann' },
  { id: 'm2', name: 'Two', root: '' },
]

function here(href: string, kept: Record<string, string> = {}) {
  const storage = new Map(Object.entries(kept))
  const went: string[] = []
  let shown = href
  let minted = 0
  const at: Here = {
    href,
    storage: { getItem: (key) => storage.get(key) ?? null, setItem: storage.set.bind(storage) },
    replace: (url) => {
      shown = url.toString()
    },
    go: (url) => void went.push(url.toString()),
    mint: () => `p${(minted += 1)}`,
  }
  return { at, storage, went, shown: () => shown }
}

test('a first window opens the first machine at its root, kept under the page’s old keys', () => {
  const page = here('https://code.test/')
  const where = machineLocation(MACHINES, page.at)
  expect(where.machine.id).toBe('m1')
  expect(where.at).toEqual({
    id: 'm1',
    name: 'One',
    folder: '/home/ann',
    kept: 'localix.preview.project.m1',
    closed: false,
  })
  expect(page.storage.get('localix.preview.active.m1')).toBe('m1')
  expect(page.storage.get('localix.preview.project.m1')).toBe('/home/ann')
  expect(page.shown()).toBe('https://code.test/#/machines/m1/projects/p1')
})

test('the machine and project kept come back; a machine with no root opens with none', () => {
  const kept = {
    'localix.preview.active.m1': 'm2',
    'localix.preview.project.m2': '',
  }
  const page = here('https://code.test/', kept)
  const where = machineLocation(MACHINES, page.at)
  expect(where.machine.id).toBe('m2')
  expect(where.at.closed).toBe(true)
  expect(where.at.folder).toBe('')
  expect(page.shown()).toBe('https://code.test/#/machines/m2')
})

test('the address names a project by the key this browser minted for it', () => {
  const kept = { 'localix.preview.project.m1.ref.k9': '/w/shop' }
  const page = here('https://code.test/#/machines/m1/projects/k9', kept)
  expect(machineLocation(MACHINES, page.at).at.folder).toBe('/w/shop')
})

test('choosing a machine or a project goes to an address that names it', () => {
  const picking = here('https://code.test/')
  machineLocation(MACHINES, picking.at).select('m2')
  expect(picking.went).toEqual(['https://code.test/#/machines/m2'])
  const opening = here('https://code.test/')
  machineLocation(MACHINES, opening.at).openProject('/w/two')
  expect(opening.went).toEqual(['https://code.test/#/machines/m1/projects/p2'])
  expect(opening.storage.get('localix.preview.project.m1')).toBe('/w/two')
})

test('a chat chosen with no project open goes with its project, named in its address', () => {
  const opening = here('https://code.test/#/machines/m1/settings/agents')
  machineLocation(MACHINES, opening.at).openProject('/w/shop', 's7')
  expect(opening.went).toEqual(['https://code.test/#/machines/m1/projects/p2/chats/s7'])
  // The window it opens reads the place, its chat in front, and a reload keeps it.
  const next = here(opening.went[0] ?? '', Object.fromEntries(opening.storage))
  const where = machineLocation(MACHINES, next.at)
  expect(where.at.folder).toBe('/w/shop')
  expect(where.route).toMatchObject({ named: true, first: { chat: 's7', project: 'p2' } })
  expect(next.shown()).toBe('https://code.test/#/machines/m1/projects/p2/chats/s7')
})

test('the place inside the window comes with it; another project or machine leaves it behind', () => {
  const opening = here('https://code.test/#/machines/m1/chats/s7/settings/agents')
  const location = machineLocation(MACHINES, opening.at)
  expect(location.route.first.settings?.section).toBe('agents')
  location.openProject('/w/two')
  location.select('m2')
  expect(opening.went).toEqual([
    'https://code.test/#/machines/m1/projects/p2',
    'https://code.test/#/machines/m2',
  ])
})

test('an address in the old form opens where it named and is written in the new one', () => {
  const kept = {
    'localix.preview.project.m1.ref.k9': '/w/shop',
    'localix.preview.project.m1.address./w/shop': 'k9',
  }
  const page = here('https://code.test/?window=w2&machine=m1&project=k9&chat=s7', kept)
  const where = machineLocation(MACHINES, page.at)
  expect(where.at.folder).toBe('/w/shop')
  expect(where.route).toMatchObject({ named: true, first: { chat: 's7' } })
  expect(page.shown()).toBe('https://code.test/?window=w2#/machines/m1/projects/k9/chats/s7')
})

test('a bare address names no place inside: the window opens on what it kept', () => {
  expect(machineLocation(MACHINES, here('https://code.test/').at).route.named).toBe(false)
  const refused = machineLocation(MACHINES, here('https://code.test/#/chats/<x>').at)
  expect(refused.route.named).toBe(false)
})

/** The window opened at `address` on a machine whose home is `root` (empty: not known). */
const open = (address: string, root: string, kept: Record<string, string> = {}) => {
  const page = here(`http://127.0.0.1:5311/${address}`, kept)
  const { at } = machineLocation([{ id: 'this-mac', name: 'This Mac', root }], page.at)
  const route = readRoute(new URL(page.shown()).hash)
  return { ...at, page, address: { get: (key: 'machine' | 'project') => route?.[key] ?? null } }
}

test('no project open carries no project key in the address', () => {
  const at = open('#/machines/this-mac', '')
  expect(at.closed).toBe(true)
  expect(at.address.get('machine')).toBe('this-mac')
  expect(at.address.get('project')).toBeNull()
})

test("a key this browser never minted is dropped: the window opens at the machine's start", () => {
  const stranger = '529b2679-fea6-4415-95a6-d006f51a92ce'
  const at = open(`#/machines/this-mac/projects/${stranger}`, '')
  expect(at.closed).toBe(true)
  expect(at.address.get('project')).toBeNull()
  const home = open(`#/machines/this-mac/projects/${stranger}`, '/Users/me')
  expect(home.folder).toBe('/Users/me')
  expect(home.address.get('project')).not.toBe(stranger)
})

test('a project open keeps its key, and the key opens it again', () => {
  const first = open('#/machines/this-mac', '/Users/me')
  const key = first.address.get('project')
  expect(key).not.toBeNull()
  const kept = Object.fromEntries(first.page.storage)
  kept['localix.preview.project.this-mac'] = ''
  const again = open(`#/machines/this-mac/projects/${key ?? ''}`, '', kept)
  expect(again.folder).toBe('/Users/me')
  expect(again.closed).toBe(false)
})

test('an old address whose parts are not ids is no place, never read into one', () => {
  const page = here('https://code.test/?machine=m1&project=x%2Fchats%2Fevil')
  expect(machineLocation(MACHINES, page.at).route.named).toBe(false)
  expect(page.shown()).toBe('https://code.test/#/machines/m1/projects/p1')
})

/** The account's computers as the window lists them: each with its state. */
const ready = { kind: 'ready' } as const
const offline = { kind: 'offline', seen: 1 } as const
const COMPUTERS = [
  { id: 'vm', name: 'VM', root: '', state: offline },
  { id: 'mac', name: 'Mac', root: '', state: ready },
  { id: 'box', name: 'Box', root: '', state: { kind: 'remote_off' } as const },
]

test('with no place named, a computer that is ready is opened over one that is not', () => {
  const where = machineLocation(COMPUTERS, here('https://code.test/').at)
  expect(where.machine.id).toBe('mac')
})

test('the computer this device used last is opened while it can be reached', () => {
  const two = [...COMPUTERS, { id: 'desk', name: 'Desk', root: '', state: ready }]
  const kept = { 'localix.preview.active.vm': 'desk' }
  expect(machineLocation(two, here('https://code.test/', kept).at).machine.id).toBe('desk')
})

test('the computer used last that cannot be reached gives way to one that is ready', () => {
  const kept = { 'localix.preview.active.vm': 'box' }
  expect(machineLocation(COMPUTERS, here('https://code.test/', kept).at).machine.id).toBe('mac')
})

test('with none ready, the computer used last is opened, so its words are about the one known', () => {
  const none = COMPUTERS.map((each) => ({ ...each, state: offline }))
  const kept = { 'localix.preview.active.vm': 'box' }
  expect(machineLocation(none, here('https://code.test/', kept).at).machine.id).toBe('box')
  expect(machineLocation(none, here('https://code.test/').at).machine.id).toBe('vm')
})

test('the computer used last is found however the list is ordered this time', () => {
  const kept = { 'localix.preview.active.mac': 'box' }
  const none = COMPUTERS.map((each) => ({ ...each, state: offline }))
  expect(machineLocation(none, here('https://code.test/', kept).at).machine.id).toBe('box')
})

test('a computer the address names is opened as it is, reachable or not', () => {
  const where = machineLocation(COMPUTERS, here('https://code.test/#/machines/vm').at)
  expect(where.machine.id).toBe('vm')
})
