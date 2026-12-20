/**
 * A paste reads the clipboard by the app's own reader where it gives one (a phone's WebView
 * refuses the page's), and a refused read is said, never taken for an empty clipboard.
 */
import { expect, test } from 'bun:test'

import { ClipboardRefused, readClipboard, setClipboardReader } from '../src/lib/clipboard.ts'

test("the page's own read, refused, is a refusal with what to do", async () => {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { clipboard: { readText: () => Promise.reject(new Error('NotAllowedError')) } },
  })
  const refused = await readClipboard().catch((why: unknown) => why)
  expect(refused).toBeInstanceOf(ClipboardRefused)
  expect((refused as Error).message).toContain('clipboard')
})

test("the app's reader takes the page's place, and its failure is a refusal too", async () => {
  setClipboardReader(() => Promise.resolve('ls -la'))
  expect(await readClipboard()).toBe('ls -la')
  setClipboardReader(() => Promise.reject(new Error('denied')))
  expect(await readClipboard().catch((why: unknown) => why)).toBeInstanceOf(ClipboardRefused)
})
