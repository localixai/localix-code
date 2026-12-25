/**
 * The dock's queue: a row per waiting prompt with what can be asked of it, each press an ask of
 * localixd and nothing done here; a line that says why the queue waits, with Resume; and of a
 * prompt that may have gone already, that alone. One localixd has not said it has has no buttons.
 */
import { afterAll, afterEach, describe, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { HeldReason, Intent, QueuedPrompt, SessionView } from '@localix-code/contracts'
import { promptKey, sessionId } from '@localix-code/contracts'

import { Queue } from '../src/dock/queue.tsx'
import type { UiHost } from '../src/host.tsx'
import { HostProvider } from '../src/host.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())
MotionGlobalConfig.skipAnimations = true

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  document.body.innerHTML = ''
})

const must = <T,>(value: T | null | undefined): T => {
  if (value === null || value === undefined) throw new Error('a fixture is missing')
  return value
}
const S1 = must(sessionId('s1'))

const prompt = (key: string, change: Partial<QueuedPrompt> = {}): QueuedPrompt => ({
  key: must(promptKey(key)),
  parts: [{ kind: 'text', text: `do ${key}` }],
  state: 'waiting',
  editable: true,
  ...change,
})

async function draw(queue: readonly QueuedPrompt[], queueHeld: HeldReason | null = null) {
  const posted: Intent[] = []
  const host = { post: (intent: Intent) => void posted.push(intent) } as unknown as UiHost
  const session = { id: S1, queue, queueHeld } as unknown as SessionView
  const at = document.body.appendChild(document.createElement('div'))
  root = createRoot(at)
  await act(async () =>
    root?.render(
      <HostProvider value={host}>
        <Queue session={session} />
      </HostProvider>,
    ),
  )
  const labels = (row: number) =>
    [...must(at.querySelectorAll('li')[row]).querySelectorAll('button')].map((button) =>
      button.getAttribute('aria-label'),
    )
  const press = (row: number, label: string) =>
    act(async () =>
      must(
        at.querySelectorAll('li')[row]?.querySelector<HTMLElement>(`[aria-label="${label}"]`),
      ).click(),
    )
  return { at, posted, labels, press }
}

describe('a row', () => {
  test('offers what can be asked of it, and each press asks localixd and does nothing here', async () => {
    const { at, posted, labels, press } = await draw([
      prompt('a'),
      prompt('b', { editable: false }),
    ])
    expect(labels(0)).toEqual(['Send now', 'Merge into one message', 'Edit', 'Remove from queue'])
    expect(labels(1)).toEqual(['Remove from queue'])
    await press(0, 'Send now')
    await press(0, 'Edit')
    await press(1, 'Remove from queue')
    expect(posted).toEqual([
      { type: 'queue.now', session: S1, key: must(promptKey('a')) },
      { type: 'queue.edit', session: S1, key: must(promptKey('a')) },
      { type: 'queue.remove', session: S1, key: must(promptKey('b')) },
    ])
    expect(at.querySelectorAll('li')).toHaveLength(2)
  })

  test('merging gives the one message a key of its own', async () => {
    const { posted, press } = await draw([prompt('a'), prompt('b')])
    await press(0, 'Merge into one message')
    const [merge] = posted
    expect(merge).toMatchObject({ type: 'queue.merge', session: S1 })
    expect(merge && 'key' in merge ? String(merge.key) : 'a').not.toBe('a')
  })

  test('localixd has not said it has offers nothing, and nothing is merged until it does', async () => {
    const putting = prompt('b', { state: 'putting', editable: false })
    const { labels } = await draw([prompt('a'), putting])
    expect(labels(0)).toEqual(['Send now', 'Edit', 'Remove from queue'])
    expect(labels(1)).toEqual([])
  })
})

describe('a queue that waits for the person', () => {
  test('says why, with Resume', async () => {
    const words: Readonly<Record<HeldReason, string>> = {
      cancelled: 'Paused after the stop',
      error: 'Paused after the turn failed',
      restarted: 'Paused after the service restarted',
    }
    for (const [reason, said] of Object.entries(words) as [HeldReason, string][]) {
      const { at, posted } = await draw([prompt('a')], reason)
      const line = must(at.querySelector('[role="status"]'))
      expect(line.textContent).toBe(`${said}Resume`)
      await act(async () => must(line.querySelector('button')).click())
      expect(posted).toEqual([{ type: 'queue.resume', session: S1 }])
      await act(async () => root?.unmount())
    }
  })

  test('of a first message that may have gone already says that alone', async () => {
    const { at } = await draw([prompt('a', { state: 'unsure' }), prompt('b')], 'restarted')
    const line = must(at.querySelector('[role="status"]'))
    expect(line.textContent).toBe('Paused: the first may have been sentResume')
  })

  test('one that goes on by itself says nothing', async () => {
    const { at } = await draw([prompt('a')])
    expect(at.querySelector('[role="status"]')).toBeNull()
  })
})
