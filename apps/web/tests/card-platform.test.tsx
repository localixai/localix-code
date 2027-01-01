/**
 * What the page of the window over other apps has of the platform it runs on: a link in an answer asks and opens in the person's
 * browser, which the shell allows it, and what the system refuses can be allowed from there. The person's switch is not its own.
 */
import { afterEach, beforeEach, expect, test } from 'bun:test'

import type { LinkActions, SmallWindowPort } from '@localix-code/ui'
import { Window } from 'happy-dom'
import { act } from 'react'

import { startCardPlatform } from '../src/host/platform/index.ts'

const GLOBALS = [
  'window',
  'document',
  'location',
  'navigator',
  'localStorage',
  'HTMLElement',
  'ResizeObserver',
  'MutationObserver',
  'HTMLInputElement',
  'Element',
  'SVGElement',
  'Node',
  'matchMedia',
  'getComputedStyle',
  'requestAnimationFrame',
  'cancelAnimationFrame',
]

let page: Window
const saved = new Map<string, unknown>()
const put = (name: string, value: unknown) =>
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })

beforeEach(() => {
  page = new Window({ url: 'http://tauri.localhost/' })
  for (const name of GLOBALS) {
    saved.set(name, Reflect.get(globalThis, name))
    const value: unknown = Reflect.get(page, name)
    put(name, typeof value === 'function' && /^[a-z]/.test(name) ? value.bind(page) : value)
  }
  put('IS_REACT_ACT_ENVIRONMENT', true)
})
afterEach(async () => {
  await page.happyDOM.close()
  for (const [name, value] of saved) put(name, value)
  put('IS_REACT_ACT_ENVIRONMENT', undefined)
})

test('a link in an answer opens in the browser, and the small window’s own leaves are known, its switch left alone', async () => {
  const opened: string[] = []
  const asked: string[] = []
  const links: LinkActions = {
    open: (url) => Promise.resolve(void opened.push(url)),
    copy: () => Promise.resolve(),
    log: () => undefined,
    tabs: false,
  }
  const small = {
    there: () => (asked.push('there'), Promise.resolve({ reads: true, sees: true })),
    hear: () => () => undefined,
    on: (is: boolean) => void asked.push(`on ${is}`),
    full: (is: boolean) => void asked.push(`full ${is}`),
  } as unknown as SmallWindowPort
  await act(async () => startCardPlatform({ computerFiles: null, links, small, microphone: null }))
  expect(asked).toEqual(['there'])
  const link = document.body.appendChild(document.createElement('a'))
  link.href = 'https://example.dev/docs'
  await act(async () => link.click())
  const row = document.querySelector<HTMLElement>('[role="menuitem"]')
  expect(row?.textContent?.trim()).toBe('Open')
  await act(async () => row?.click())
  expect(opened).toEqual(['https://example.dev/docs'])
})

/** What a window's page may open, of the capabilities the shell gives it. */
const allowed = async (name: string) => {
  const at = new URL(`../src-tauri/capabilities/${name}.json`, import.meta.url)
  const { permissions } = (await Bun.file(at).json()) as { permissions: readonly unknown[] }
  return permissions.find((it) => (it as { identifier?: string }).identifier !== undefined)
}

test('the shell lets that page open what the app’s window may', async () => {
  expect(await allowed('card')).toEqual(await allowed('desktop'))
})
