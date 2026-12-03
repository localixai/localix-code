/**
 * A chain of tool calls opens where it stands: its line is a disclosure, its steps unfold under it
 * in the conversation, and pressed again they fold away. Nothing opens over the chat.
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

async function drawn() {
  const box = page.document.createElement('div')
  page.document.body.append(box)
  const root = createRoot(box as unknown as HTMLElement)
  await act(async () => {
    root.render(
      <SessionScopeProvider value={scope}>
        <ActivityLine id={id('c1')} steps={steps} />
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
