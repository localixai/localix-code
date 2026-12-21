/**
 * The rules for commit messages where they are read: on a desktop a field on the page, sent as it
 * is left; in a phone's window a row with the rules' first line (Default when there are none)
 * that opens them in the ui's one dialog, whose Save sends what was typed and Cancel nothing.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { Intent } from '@localix-code/contracts'

import { CommitRules } from '../src/home/chat-settings.tsx'
import type { UiHost } from '../src/host.tsx'
import { HostProvider } from '../src/host.tsx'
import { PHONE_QUERY } from '../src/lib/screen.ts'
import { openPage } from './support/page.ts'

const page = openPage()
// The test's document plays no animation to its end: the dialog comes and goes at once, as the
// ui's other dialog tests have it.
MotionGlobalConfig.skipAnimations = true
afterAll(async () => page.happyDOM.close())

let root: Root | null = null
const realMatch = globalThis.matchMedia
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
  delete document.documentElement.dataset['look']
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

/** A phone's window (the window's look under 40rem), or a desktop's. */
function screen(phone: boolean): void {
  if (phone) document.documentElement.dataset['look'] = 'window'
  globalThis.matchMedia = ((query: string) => ({
    matches: phone && query === PHONE_QUERY,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof matchMedia
}

async function draw(text: string, posted: Intent[]): Promise<HTMLElement> {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () =>
    root?.render(
      <HostProvider value={recording(posted)}>
        <CommitRules text={text} />
      </HostProvider>,
    ),
  )
  return node
}

const field = () => document.querySelector<HTMLTextAreaElement>('textarea')
const button = (words: string) =>
  [...document.querySelectorAll('button')].find((one) => one.textContent?.trim() === words)

test('on a desktop the rules are a field on the page', async () => {
  screen(false)
  const node = await draw('Imperative subject', [])
  expect(field()?.value).toBe('Imperative subject')
  expect(node.querySelector('button.lx-setting')).toBeNull()
})

test('on a phone the rules are a row saying their first line, or Default', async () => {
  screen(true)
  const node = await draw('', [])
  expect(field()).toBeNull()
  expect(node.querySelector('.lx-setting-value')?.textContent).toBe('Default')
  await act(async () => root?.unmount())
  const kept = await draw('Imperative subject\nBody at 72', [])
  expect(kept.querySelector('.lx-setting-value')?.textContent).toBe('Imperative subject')
})

test('on a phone the row opens the rules in the dialog; Save sends them, Cancel nothing', async () => {
  screen(true)
  const posted: Intent[] = []
  const node = await draw('Old rules', posted)
  const row = () => node.querySelector<HTMLButtonElement>('button.lx-setting')
  await act(async () => row()?.click())
  expect(field()?.value).toBe('Old rules')
  await act(async () => button('Cancel')?.click())
  expect(field()).toBeNull()
  expect(posted).toEqual([])
  await act(async () => row()?.click())
  const typed = field()
  if (typed === null) throw new Error('the dialog has no field')
  await act(async () => {
    typed.value = 'New rules\nSecond line'
    typed.dispatchEvent(new page.Event('input', { bubbles: true }) as never)
  })
  await act(async () => button('Save')?.click())
  expect(posted).toEqual([
    { type: 'setting', field: 'commitInstructions', value: 'New rules\nSecond line' },
  ])
  expect(field()).toBeNull()
})
