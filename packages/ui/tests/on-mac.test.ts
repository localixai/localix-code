/**
 * The one check of whether the page is on a Mac, which every key and keycap asks: by the
 * browser's platform in any case, else by its user agent where the platform is left empty.
 */
import { afterEach, expect, test } from 'bun:test'

import { onMac } from '../src/workspace/key-table.ts'

const own = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
afterEach(() => {
  if (own !== undefined) Object.defineProperty(globalThis, 'navigator', own)
})

const on = (platform: string, userAgent = ''): boolean => {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { platform, userAgent },
  })
  return onMac()
}

test('a Mac, an iPhone and an iPad are Macs, by the platform in any case', () => {
  expect(on('MacIntel')).toBe(true)
  expect(on('iPhone')).toBe(true)
  expect(on('ipad')).toBe(true)
})

test('an empty platform is read from the user agent', () => {
  expect(on('', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe(true)
  expect(on('', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe(false)
})

test('Windows, Linux and Android are not', () => {
  expect(on('Win32')).toBe(false)
  expect(on('Linux x86_64')).toBe(false)
  expect(on('Linux armv8l')).toBe(false)
})
