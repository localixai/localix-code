/**
 * The chips of a message as a person presses them, in the draft and once it is sent: an image
 * opens in the host's own preview where the host has one and a mouse is the pointer, else large in
 * the page; a file opens at its lines; gathered context unfolds the text that was sent.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import type { HostView, Intent, PromptPart, SessionId, UserItem } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { AbilitiesProvider } from '../src/abilities.tsx'
import { FolderButton } from '../src/composer/folder-button.tsx'
import { RefChip } from '../src/composer/ref-chip.tsx'
import type { Signal, UiHost } from '../src/host.tsx'
import { HostProvider } from '../src/host.tsx'
import { COARSE_QUERY } from '../src/lib/screen.ts'
import { UserMessage } from '../src/session/items/user-message.tsx'
import { SessionScopeProvider } from '../src/session/session-context.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
const realMatch = globalThis.matchMedia
let finger = false
globalThis.matchMedia = ((query: string) => ({
  matches: finger && query === COARSE_QUERY,
  media: query,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
})) as unknown as typeof matchMedia
let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  finger = false
  document.body.innerHTML = ''
})
afterAll(async () => {
  globalThis.matchMedia = realMatch
  await page.happyDOM.close()
})

const IMAGE = { kind: 'image', mime: 'image/png', data: 'AAAA', name: 'shot.png' } as const
const OPEN = { type: 'image.open', mime: 'image/png', data: 'AAAA', name: 'shot.png' } as const

/** `what` in a host that opens images where `opens`; what it posted, and how the host answers. */
async function drawn(opens: boolean, what: (post: (intent: Intent) => void) => ReactNode) {
  const posted: Intent[] = []
  const post = (intent: Intent): void => void posted.push(intent)
  const heard = new Set<(signal: Signal) => void>()
  const listen = (listener: (signal: Signal) => void) => {
    heard.add(listener)
    return () => void heard.delete(listener)
  }
  const host = { post, listen } as unknown as UiHost
  const intents: HostView['intents'] = opens ? ['image.open'] : []
  const can: HostView = { intents, context: [], bindings: {}, dropHint: null, daemon: [] }
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () =>
    root?.render(
      <HostProvider value={host}>
        <AbilitiesProvider value={can}>{what(post)}</AbilitiesProvider>
      </HostProvider>,
    ),
  )
  const told = (signal: Signal) =>
    act(async () => {
      for (const listener of heard) listener(signal)
    })
  return { posted, node, told }
}

const draft = (post: (intent: Intent) => void) => (
  <RefChip part={IMAGE} post={post} remove={() => undefined} />
)
const sent =
  (...parts: PromptPart[]) =>
  (post: (intent: Intent) => void) => {
    const scope = { id: 's1' as SessionId, cwd: '/w', asked: new Set<never>(), post }
    const item = { kind: 'user', id: 'u1', parts, echo: false } as unknown as UserItem
    return (
      <SessionScopeProvider value={{ ...scope, showThoughts: false }}>
        <UserMessage item={item} />
      </SessionScopeProvider>
    )
  }

const press = (node: HTMLElement) =>
  act(async () => node.querySelector<HTMLButtonElement>('.lx-chip-main')?.click())
/** Whether a picture is shown large over the page. */
const large = () => document.querySelector('[role="dialog"]') !== null

for (const [name, chip] of [
  ['in the draft', draft],
  ['sent', sent(IMAGE)],
] as const) {
  test(`an image ${name} opens in the host's preview where it has one`, async () => {
    const { posted, node } = await drawn(true, chip)
    await press(node)
    expect(posted).toEqual([OPEN])
    expect(large()).toBe(false)
  })

  test(`an image ${name} opens large where the host has no preview, and under a finger`, async () => {
    const without = await drawn(false, chip)
    await press(without.node)
    expect(large()).toBe(true)
    await act(async () => root?.unmount())
    document.body.innerHTML = ''
    finger = true
    const { posted, node } = await drawn(true, chip)
    await press(node)
    expect(large()).toBe(true)
    expect([...without.posted, ...posted]).toEqual([])
  })
}

test('a sent file opens at its lines, named with them', async () => {
  const file: PromptPart = { kind: 'file', path: '/w/a.ts', lines: { start: 3, end: 9 } }
  const { posted, node } = await drawn(false, sent(file))
  expect(node.querySelector('.lx-chip')?.textContent).toBe('a.ts:3-9')
  await press(node)
  expect(posted).toEqual([{ type: 'file.open', path: file.path, lines: file.lines, side: false }])
})

test('sent context unfolds the text that went with it, and posts nothing', async () => {
  const problems = { kind: 'context', source: 'problems', label: 'Problems', text: 'a.ts:1 error' }
  const { posted, node } = await drawn(true, sent(problems as unknown as PromptPart))
  expect(node.textContent).not.toContain('a.ts:1 error')
  await press(node)
  expect(node.querySelector('.lx-user-context')?.textContent).toBe('a.ts:1 error')
  expect(posted).toEqual([])
})

test('the new chat’s folder is the one the editor’s picker answers its own press with', async () => {
  const chosen: string[] = []
  const button = () => <FolderButton name="shop" choose={(path) => void chosen.push(path)} />
  const { posted, node, told } = await drawn(false, button)
  const ask = async () => {
    await act(async () => node.querySelector('button')?.click())
    const last = posted.at(-1)
    if (last?.type !== 'pick') throw new Error('no pick asked')
    return last.request
  }
  const first = await ask()
  await told({ type: 'picked', request: first + 100, value: '/w/other' })
  expect(chosen).toEqual([])
  await told({ type: 'picked', request: first, value: '/w/api' })
  expect(chosen).toEqual(['/w/api'])
  // Dismissed: the folder stays as it was.
  await told({ type: 'picked', request: await ask(), value: null })
  expect(chosen).toEqual(['/w/api'])
})
