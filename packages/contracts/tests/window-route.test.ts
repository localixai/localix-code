/**
 * The place a window shows, as its address names it in the fragment: one route type, one parser
 * and one writer. A place written and read again is the same place; the fragment is outside input,
 * so what is not ours whole is refused, and a section that does not exist is Settings' list.
 */
import { expect, test } from 'bun:test'
import * as fc from 'fast-check'

import type { WindowRoute } from '../src/window-route.ts'
import {
  isRouteId,
  MAX_ADDRESS,
  NO_PLACE,
  readRoute,
  SETTINGS_SECTIONS,
  writeRoute,
} from '../src/window-route.ts'

const id = fc.stringMatching(/^[A-Za-z0-9_-]{1,40}$/).filter((text) => text !== 'this')
const settings = fc.oneof(
  fc.constant(null),
  fc.record({ section: fc.constant(null), machine: fc.constant(null), here: fc.constant(false) }),
  fc.record({
    section: fc.constantFrom(...SETTINGS_SECTIONS.filter((section) => section !== 'computers')),
    machine: fc.constant(null),
    here: fc.constant(false),
  }),
  fc.record({
    section: fc.constant('computers' as const),
    machine: fc.option(id),
    here: fc.constant(false),
  }),
  fc.record({
    section: fc.constant('computers' as const),
    machine: fc.constant(null),
    here: fc.constant(true),
  }),
)
const route: fc.Arbitrary<WindowRoute> = fc.record({
  machine: fc.option(id),
  project: fc.option(id),
  chat: fc.option(id),
  settings,
}) as fc.Arbitrary<WindowRoute>

test('every place written and read again is the same place', () => {
  fc.assert(
    fc.property(route, (place) => {
      const address = writeRoute(place)
      expect(address === '' ? NO_PLACE : readRoute(address)).toEqual(place)
    }),
  )
})

test('the address reads as a person would write it', () => {
  const place: WindowRoute = {
    machine: 'd41d8e68',
    project: '8ea47f93-0670',
    chat: 'af6e199a' as WindowRoute['chat'],
    settings: { section: 'agents', machine: null, here: false },
  }
  expect(writeRoute(place)).toBe(
    '#/machines/d41d8e68/projects/8ea47f93-0670/chats/af6e199a/settings/agents',
  )
  expect(writeRoute({ ...NO_PLACE, settings: { section: null, machine: null, here: false } })).toBe(
    '#/settings',
  )
  expect(
    writeRoute({ ...NO_PLACE, settings: { section: 'computers', machine: null, here: true } }),
  ).toBe('#/settings/computers/this')
  expect(writeRoute(NO_PLACE)).toBe('')
})

test('no address, or an empty one, is no place', () => {
  expect(readRoute('')).toBeNull()
  expect(readRoute('#')).toBeNull()
  expect(readRoute('#/')).toEqual(NO_PLACE)
})

test('a section that does not exist is Settings’ list; a page under one that has none is dropped', () => {
  expect(readRoute('#/machines/m1/settings/nowhere')?.settings).toEqual({
    section: null,
    machine: null,
    here: false,
  })
  expect(readRoute('#/settings/agents/m1')?.settings).toEqual({
    section: 'agents',
    machine: null,
    here: false,
  })
})

test('an address not ours, too long, out of order or with what no id holds is refused', () => {
  for (const hostile of [
    '#javascript:alert(1)',
    '#/chats/<script>',
    '#/machines/../../etc',
    '#/machines/m1/projects/https:%2F%2Fevil.test',
    '#/projects/p1/machines/m1',
    '#/machines/m1/machines/m2',
    '#/machines/m1/files/x',
    '#/machines',
    '#/machines/m1/settings/machines/a%2Fb',
    '#chat=s9',
    `#/chats/${'a'.repeat(MAX_ADDRESS)}`,
  ])
    expect(readRoute(hostile)).toBeNull()
})

test('an id holds letters, digits, `_` and `-`, with at most one internal `:` for scoped keys', () => {
  expect(
    ['d41d8e68', 'af6e199a-080c', 'a_b', 'phone:ubuntu', 'account:47b95833d41d8e68'].every(
      isRouteId,
    ),
  ).toBe(true)
  expect(
    ['', 'a/b', 'x/chats/y', '%2F', 'a b', '<x>', 'https:', ':x', 'a:b:c'].some(isRouteId),
  ).toBe(false)
  const phonePlace: WindowRoute = {
    machine: 'account:47b95833d41d8e68',
    project: '8ea47f93-0670',
    chat: 'af6e199a' as WindowRoute['chat'],
    settings: null,
  }
  expect(readRoute(writeRoute(phonePlace))).toEqual(phonePlace)
})

test('an address of the old Machines section opens Computers, and is written anew', () => {
  const old = readRoute('#/settings/machines/this')
  expect(old?.settings).toEqual({ section: 'computers', machine: null, here: true })
  expect(old === null ? '' : writeRoute(old)).toBe('#/settings/computers/this')
  expect(readRoute('#/settings/machines/m1')?.settings).toEqual({
    section: 'computers',
    machine: 'm1',
    here: false,
  })
})
