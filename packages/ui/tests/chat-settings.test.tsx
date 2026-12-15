/**
 * The chat's settings show what applies where they are read: on a touch screen the keyboard's
 * Return always breaks a line (`entersSend`), so the Enter switch is not offered there; with keys
 * it is, beside the rest.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { Intent } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { ChatSettings } from '../src/home/chat-settings.tsx'
import type { UiHost } from '../src/host.tsx'
import { HostProvider } from '../src/host.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => page.happyDOM.close())

let root: Root | null = null
const realMatch = globalThis.matchMedia
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
  globalThis.matchMedia = realMatch
})

/** A host that keeps what is posted and answers nothing else. */
function recording(posted: Intent[]): UiHost {
  const idle = (): unknown =>
    new Proxy(() => undefined, { get: () => idle(), apply: () => undefined })
  return new Proxy(idle() as object, {
    get: (_target, key) => (key === 'post' ? (intent: Intent) => posted.push(intent) : idle()),
  }) as UiHost
}

/** The main pointer: a finger, or a mouse. */
function pointer(coarse: boolean): void {
  globalThis.matchMedia = ((query: string) => ({
    matches: coarse && query === '(pointer: coarse)',
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof matchMedia
}

async function names(): Promise<string[]> {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () =>
    root?.render(
      <HostProvider value={recording([])}>
        <ChatSettings state={EMPTY_STATE} />
      </HostProvider>,
    ),
  )
  return [...node.querySelectorAll('[role="switch"]')].map(
    (one) => one.getAttribute('aria-label') ?? one.closest('label,li,div')?.textContent ?? '',
  )
}

test('with keys, Enter sends is offered beside the rest', async () => {
  pointer(false)
  const shown = (await names()).join(' | ')
  expect(shown).toContain('Enter sends the message')
  expect(shown).toContain('Keep thoughts open')
})

test('on a touch screen, Enter sends is not offered: its Return always breaks a line', async () => {
  pointer(true)
  const shown = (await names()).join(' | ')
  expect(shown).not.toContain('Enter sends the message')
  expect(shown).toContain('Keep thoughts open')
})
