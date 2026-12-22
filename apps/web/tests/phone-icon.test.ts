/**
 * The menu of the phone's app icon: a link that opened the app waits for a machine's window and is
 * opened there once, one that comes later opens at once, in the window on the screen; the last
 * chats are told, and taken off when there is no one's to name.
 */
import { afterEach, expect, test } from 'bun:test'

import type { WindowRoute } from '@localix-code/contracts'
import { NO_PLACE, sessionId } from '@localix-code/contracts'
import { createPageStore, routeNow, startRoute, stopRoute } from '@localix-code/ui'

import { iconMenu } from '../app/phone-icon.ts'
import { appLinkOf } from '../src/host/app-links.ts'
import { memoryPort } from '../src/host/window-route.ts'

Object.assign(globalThis, { requestAnimationFrame: (run: () => void) => (run(), null) })
afterEach(() => stopRoute())

const HERE: WindowRoute = { ...NO_PLACE, machine: 'm1', project: 'p1' }
const chat = sessionId('s-1')
const page = () => createPageStore({ post: () => undefined, saved: null, save: () => undefined })

function icon() {
  const listeners: ((url: string) => void)[] = []
  const told: (readonly object[])[] = []
  const menu = iconMenu({
    returns: (heard) => listeners.push(heard),
    recents: (now) => told.push(now),
  })
  const press = (url: string) => listeners.forEach((listener) => listener(url))
  return { menu, press, told }
}

test('a link that opened the app waits for the window, and is opened there once', () => {
  const { menu, press } = icon()
  press(appLinkOf({ ...HERE, chat }))
  startRoute(memoryPort(), HERE)
  const stop = menu.follow(page())
  expect(routeNow().chat).toBe(chat)
  stop()
  stopRoute()
  startRoute(memoryPort(), HERE)
  menu.follow(page())
  expect(routeNow().chat).toBeNull()
})

test('New Session opens a new chat in the window on the screen', () => {
  const { menu, press } = icon()
  startRoute(memoryPort(), HERE)
  const store = page()
  if (chat !== null) store.host.navigate({ kind: 'session', session: chat })
  menu.follow(store)
  press('ai.localix.code://new')
  expect(store.snapshot().route).toEqual({ kind: 'home' })
})

test('no chats are named once there is no one to name them for', () => {
  const { menu, told } = icon()
  menu.clear()
  expect(told).toEqual([[]])
})
