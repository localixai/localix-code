/**
 * Settings' Terminal section shows only what its device can use: Option as Meta is a setting of
 * a keyboard's Option key, so a screen under a finger, which has no such key, does not offer it
 * (seen on the phone, 2026-12-16); Ligatures is the code font's and stays everywhere.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { TerminalSection } from '../src/home/settings-look.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => {
  await page.happyDOM.close()
})

/** The section as the page draws it: its words. */
async function drawn(): Promise<string> {
  const host = document.createElement('div')
  document.body.append(host)
  await act(async () => createRoot(host).render(<TerminalSection />))
  return host.textContent ?? ''
}

/** The page's media for a pointer of the given kind, as `matchMedia` answers it. */
function pointer(coarse: boolean): void {
  Object.assign(globalThis, {
    matchMedia: (query: string) => ({
      matches: coarse && query.includes('pointer: coarse'),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  })
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'matchMedia')
})

test('with a keyboard, Option as Meta and Ligatures', async () => {
  pointer(false)
  const html = await drawn()
  expect(html).toContain('Option key as Meta')
  expect(html).toContain('Ligatures')
})

test('under a finger there is no Option key to set', async () => {
  pointer(true)
  const html = await drawn()
  expect(html).not.toContain('Option key as Meta')
  expect(html).toContain('Ligatures')
})
