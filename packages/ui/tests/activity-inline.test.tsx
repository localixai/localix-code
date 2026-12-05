/**
 * A chain of tool calls opens where it stands: its line is a disclosure, its steps unfold under it
 * in the conversation, and pressed again they fold away. Nothing opens over the chat. A lone call
 * is its own step: no chain line around it.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { sessionId } from '@localix-code/contracts'
import type { Step } from '../src/lib/rows.ts'
import { ActivityLine } from '../src/session/activity/activity-line.tsx'
import { SessionScopeProvider } from '../src/session/session-context.tsx'
import { id, tool } from './support/items.ts'

const page = new Window()

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
})
afterAll(async () => {
  await page.happyDOM.close()
})

const steps: readonly Step[] = [
  { kind: 'tool', tool: tool('t1', { title: 'Read cart.ts' }), children: [] },
  { kind: 'tool', tool: tool('t2', { title: 'Read products.ts' }), children: [] },
]

const scope = {
  id:
    sessionId('s1') ??
    (() => {
      throw new Error('no id')
    })(),
  cwd: '/p',
  asked: new Set<never>(),
  busy: false,
  showThoughts: false,
  post: () => undefined,
}

async function drawn(chain: readonly Step[] = steps) {
  const box = page.document.createElement('div')
  page.document.body.append(box)
  const root = createRoot(box as unknown as HTMLElement)
  await act(async () => {
    root.render(
      <SessionScopeProvider value={scope}>
        <ActivityLine id={id('c1')} steps={chain} />
      </SessionScopeProvider>,
    )
  })
  return box
}

describe('a chain opens inline', () => {
  test('its line unfolds its steps under it, and folds them again', async () => {
    const box = await drawn()
    const line = box.querySelector('button.lx-activity-line')
    expect(line?.getAttribute('aria-expanded')).toBe('false')
    expect(box.querySelector('[aria-label="Steps"]')).toBeNull()
    await act(async () => (line as unknown as HTMLElement).click())
    expect(line?.getAttribute('aria-expanded')).toBe('true')
    const list = box.querySelector('[aria-label="Steps"]')
    expect(list?.textContent).toContain('cart.ts')
    expect(page.document.querySelector('[role="dialog"]')).toBeNull()
    await act(async () => (line as unknown as HTMLElement).click())
    expect(line?.getAttribute('aria-expanded')).toBe('false')
  })
})

describe('a lone call is its own step', () => {
  test('one call with something to show is one fold, not a chain line around a step', async () => {
    const lone: readonly Step[] = [
      {
        kind: 'tool',
        tool: tool('t3', { title: 'Run', tool: 'execute', output: 'Exit code: 0' }),
        children: [],
      },
    ]
    const box = await drawn(lone)
    expect(box.querySelector('button.lx-activity-line')).toBeNull()
    expect(box.querySelectorAll('.lx-step')).toHaveLength(1)
    expect(box.querySelector('[aria-label="Steps"]')).toBeNull()
  })
})
