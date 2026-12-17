/**
 * The phone drawer's pages of places as a short history (`places-over.ts`): the switch shows the
 * projects, ‹ goes up to the machines, Back shows the page before, and a page shown just before
 * is gone back to instead of stacked. And a machine's one line of words (`machine-rows.ts`).
 */
import { expect, test } from 'bun:test'

import type { MachineRow } from '../src/machines/machine-rows.ts'
import { isOwn, rowLine } from '../src/machines/machine-rows.ts'
import { backPlaces, placesAt, putPlacesOver, showPlaces } from '../src/workspace/places-over.ts'

test('up to the machines, Back to the page before, then off', () => {
  putPlacesOver(true)
  expect(placesAt()).toBe('projects')
  showPlaces('machines')
  expect(placesAt()).toBe('machines')
  // The machine in use pressed shows its projects: the page before, gone back to, not stacked.
  showPlaces('projects')
  expect(placesAt()).toBe('projects')
  showPlaces('machines')
  backPlaces()
  expect(placesAt()).toBe('projects')
  backPlaces()
  expect(placesAt()).toBeNull()
  backPlaces()
  expect(placesAt()).toBeNull()
})

test('the drawer shutting takes every page off', () => {
  putPlacesOver(true)
  showPlaces('machines')
  putPlacesOver(false)
  expect(placesAt()).toBeNull()
})

const row = (over: Partial<MachineRow>): MachineRow => ({
  id: 'm',
  name: 'M',
  status: 'online',
  tone: 'ok',
  canSwitch: false,
  word: 'Online',
  said: '',
  ...over,
})

test('a machine’s line says its state in words, never the way to it or its version', () => {
  const phone = row({
    status: 'here',
    entry: { id: 'm', name: 'M', detail: 'Stopped', way: 'phone' },
  })
  expect(rowLine(phone)).toBe('Stopped')
  expect(isOwn(phone)).toBe(true)
  const far = row({
    entry: { id: 'm', name: 'M', detail: 'relay', way: 'relay', version: '0.9.0' },
  })
  expect(rowLine(far)).toBe('Online')
  expect(isOwn(far)).toBe(false)
  const gone = row({ status: 'offline' })
  expect(rowLine(gone)).toBe('Offline')
  expect(isOwn(gone)).toBe(false)
})
