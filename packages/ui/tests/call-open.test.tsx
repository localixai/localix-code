/**
 * A step opened: its command and what it printed once each, the fields of a call that nothing else
 * says, and its actions as glyphs in its line, there only while it is open.
 */
import type { Intent, SessionId, ToolItem } from '@localix-code/contracts'
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { HostProvider } from '../src/host.tsx'
import { createPageStore } from '../src/index.ts'
import { ToolStep } from '../src/session/activity/activity-steps.tsx'
import type { SessionScope } from '../src/session/session-context.tsx'
import { SessionScopeProvider } from '../src/session/session-context.tsx'
import { tool } from './support/items.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())

async function step(call: ToolItem) {
  const posted: Intent[] = []
  const post = (intent: Intent) => void posted.push(intent)
  const { host } = createPageStore({ post, saved: null, save: () => undefined })
  const scope: SessionScope = {
    id: 's1' as SessionId,
    cwd: '/w',
    asked: new Set(),
    showThoughts: false,
    post,
  }
  const box = document.body.appendChild(document.createElement('div'))
  await act(async () =>
    createRoot(box).render(
      <HostProvider value={host}>
        <SessionScopeProvider value={scope}>
          <ToolStep tool={call} nested={[]} open={false} />
        </SessionScopeProvider>
      </HostProvider>,
    ),
  )
  const line = box.querySelector<HTMLElement>('.lx-fold-line')
  const acts = () =>
    [...box.querySelectorAll('.lx-fold-acts button')].map((one) => one.getAttribute('aria-label'))
  return { box, posted, line, acts, press: async () => act(async () => line?.click()) }
}

const COMMAND = 'bun test src'

test('a command opened says itself once, and is copied from its line', async () => {
  const { box, posted, line, acts, press } = await step(
    tool('r', {
      tool: 'execute',
      title: COMMAND,
      input: JSON.stringify({ command: COMMAND, description: 'Run the tests' }),
      body: [
        {
          kind: 'terminal',
          terminal: 't',
          command: COMMAND,
          cwd: null,
          output: '\u001b[32m3 pass\u001b[0m',
          exit: { code: 0, signal: null },
        },
      ],
    }),
  )
  expect(line?.textContent).toContain('Run the tests')
  expect(acts()).toEqual([])
  await press()
  expect(box.textContent?.split(COMMAND)).toHaveLength(2)
  expect(box.textContent).not.toContain('Input')
  expect(acts()).toEqual(['Copy output'])
  await act(async () => box.querySelector<HTMLElement>('.lx-fold-acts button')?.click())
  expect(posted).toContainEqual({ type: 'copy', text: '3 pass' })
  expect(acts()).toEqual(['Copied'])
})

test('a call asked with fields of its own lists them by name, over what it gave', async () => {
  const { box, press } = await step(
    tool('m', {
      tool: 'other',
      title: 'mcp__tracker__create_issue',
      input: JSON.stringify({ title: 'Retry gives up early', labels: ['bug', 'sync'] }),
      output: 'Created SYNC-214',
    }),
  )
  await press()
  const names = [...box.querySelectorAll('dt')].map((one) => one.textContent)
  const values = [...box.querySelectorAll('dd')].map((one) => one.textContent)
  expect(names).toEqual(['title', 'labels'])
  expect(values).toEqual(['Retry gives up early', 'bug, sync'])
  expect(box.textContent).toContain('Created SYNC-214')
  expect(box.textContent).not.toContain('{')
})

test('a file read opens from its line, and is not named again under it', async () => {
  const { box, posted, acts, press } = await step(
    tool('f', {
      tool: 'read',
      title: 'Read /w/src/a.ts',
      input: '{"file_path":"/w/src/a.ts"}',
      locations: [{ path: '/w/src/a.ts', line: 1 }],
      body: [{ kind: 'text', markdown: 'const a = 1' }],
    }),
  )
  await press()
  expect(acts()).toEqual(['Open file'])
  expect(box.querySelector('.lx-tool-places')).toBeNull()
  await act(async () => box.querySelector<HTMLElement>('.lx-fold-acts button')?.click())
  expect(posted).toContainEqual({
    type: 'file.open',
    path: '/w/src/a.ts',
    lines: { start: 1, end: 1 },
    side: false,
  })
})

test('a call at work that can be stopped offers it in its line', async () => {
  const { posted, acts, box, press } = await step(
    tool('w', { tool: 'execute', title: 'x', status: 'running', cancellable: true, output: 'a' }),
  )
  await press()
  expect(acts()).toEqual(['Copy output', 'Stop'])
  await act(async () =>
    box.querySelector<HTMLElement>('.lx-fold-acts [aria-label="Stop"]')?.click(),
  )
  expect(posted).toContainEqual({
    type: 'tool.cancel',
    session: 's1' as SessionId,
    tool: 'w' as never,
  })
})
