/**
 * The window's router: the place the window shows is the address's, read at start and as Back or
 * Forward arrives; each move writes it, a step a person can go Back from as an entry of its own and
 * a change in place over the entry it stands on. Going up from a step this page made is the tab's
 * own Back; one it did not make (an entry from before a reload) is written over instead. A page
 * with no address of its own keeps the place in memory alone.
 */
import { afterEach, expect, test } from 'bun:test'

import type { WindowRoute } from '@localix-code/contracts'
import { NO_PLACE } from '@localix-code/contracts'

import {
  followRoute,
  goAcross,
  goTo,
  goUp,
  routeNow,
  startRoute,
  stopRoute,
} from '../src/workspace/window-router.ts'
import { standInTab } from './support/route-port.ts'

afterEach(() => stopRoute())

const HOME: WindowRoute = { ...NO_PLACE, machine: 'm1', project: 'p1' }
const AGENTS: WindowRoute = { ...HOME, settings: { section: 'agents', machine: null, here: false } }

test('the start writes the place over the entry the page opened on', () => {
  const tab = standInTab([{ address: '', state: { kept: 1 } }])
  startRoute(tab.port, HOME)
  expect(tab.addresses()).toEqual(['#/machines/m1/projects/p1'])
  expect(tab.entries[0]?.state).toMatchObject({ kept: 1, lxIndex: 0 })
  expect(routeNow()).toEqual(HOME)
})

test('a step is an entry of its own, a change in place is written over', () => {
  const tab = standInTab()
  startRoute(tab.port, HOME)
  const heard: WindowRoute[] = []
  followRoute(() => heard.push(routeNow()))
  goTo(AGENTS, 'step')
  goTo({ ...AGENTS, chat: 's9' as WindowRoute['chat'] }, 'place')
  expect(tab.addresses()).toEqual([
    '#/machines/m1/projects/p1',
    '#/machines/m1/projects/p1/chats/s9/settings/agents',
  ])
  expect(heard).toHaveLength(2)
})

test('Back and Forward put the window where the entry names', () => {
  const tab = standInTab()
  startRoute(tab.port, HOME)
  goTo(AGENTS, 'step')
  tab.arrive(-1)
  expect(routeNow()).toEqual(HOME)
  tab.arrive(1)
  expect(routeNow()).toEqual(AGENTS)
  // An entry naming another machine or project is another window: the page loads it.
  tab.entries.push({ address: '#/machines/m2', state: null })
  tab.arrive(1)
  expect(tab.asked).toContain('reload')
})

test('going across to another machine or project is a step into another window', () => {
  const tab = standInTab()
  startRoute(tab.port, HOME)
  const chat = 's9' as WindowRoute['chat']
  goAcross({ ...HOME, chat })
  expect(tab.asked).toEqual(['push'])
  expect(routeNow()).toEqual({ ...HOME, chat })
  goAcross({ ...HOME, project: 'p2', chat })
  expect(tab.asked).toEqual(['push', 'push', 'reload'])
  expect(tab.addresses().at(-1)).toBe('#/machines/m1/projects/p2/chats/s9')
  // The window that leaves is not turned to the other's chat.
  expect(routeNow().project).toBe('p1')
})

test('going up from a step this page made is the tab’s Back; from one before it, a write', () => {
  const tab = standInTab()
  startRoute(tab.port, HOME)
  goTo(AGENTS, 'step')
  goUp(HOME)
  expect(tab.asked).toEqual(['push', 'back'])
  // A reload of the step: the entry is from before, so Back would leave what this page made.
  const again = standInTab([
    { address: '#/machines/m1/projects/p1', state: { lxIndex: 0, lxLoad: 'old' } },
    { address: '#/machines/m1/projects/p1/settings/agents', state: { lxIndex: 1, lxLoad: 'old' } },
  ])
  stopRoute()
  startRoute(again.port, AGENTS)
  goUp(HOME)
  expect(again.asked).toEqual([])
  expect(again.addresses().at(-1)).toBe('#/machines/m1/projects/p1')
  expect(routeNow()).toEqual(HOME)
})

test('with no address of its own the page keeps the place in memory', () => {
  goTo(AGENTS, 'step')
  expect(routeNow()).toEqual(AGENTS)
  goUp(HOME)
  expect(routeNow()).toEqual(HOME)
})
