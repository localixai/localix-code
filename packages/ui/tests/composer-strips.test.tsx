/**
 * The composer's strips of subagents and background work: folded, one line that names what goes
 * on; unfolded, a row each with how long it has worked at that moment.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import type { ReactNode } from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { SessionView, SubagentView } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import { AgentsStrip } from '../src/dock/agents-strip.tsx'
import { BackgroundStrip } from '../src/dock/background-strip.tsx'
import { SessionScopeProvider } from '../src/session/session-context.tsx'
import type { SessionScope } from '../src/session/session-context.tsx'
import { SubagentsProvider } from '../src/session/subagents/subagents-context.tsx'

const page = new Window()

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    Element: page.Element,
    Node: page.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
})
afterAll(async () => {
  await page.happyDOM.close()
})

const SESSION = sessionId('s1')
if (!SESSION) throw new Error('no id')

const scope: SessionScope = {
  id: SESSION,
  cwd: '/p',
  asked: new Set(),
  showThoughts: false,
  post: () => undefined,
}

/** Some hours ago, so that the time's words do not turn over while the test runs. */
const START = Date.now() - 2 * 3_600_000 - 60_000

function agent(id: string, parent: string | null): SubagentView {
  return {
    id,
    name: id,
    title: `task of ${id}`,
    phase: 'running',
    background: false,
    parent,
    startedAt: START,
    endedAt: null,
    report: null,
    stop: 'call',
  }
}

const work = (id: string, kind: 'terminal' | 'subagent') => ({
  kind,
  id,
  tool: null,
  title: `run ${id}`,
  lastLine: 'ready',
  stoppable: false,
  startedAt: START,
})

async function unfolded(strip: ReactNode) {
  const box = page.document.createElement('div')
  page.document.body.append(box)
  const root = createRoot(box as unknown as HTMLElement)
  await act(async () =>
    root.render(<SessionScopeProvider value={scope}>{strip}</SessionScopeProvider>),
  )
  const head = box.querySelector('.lx-strip-head')
  expect(head?.getAttribute('aria-expanded')).toBe('false')
  expect(box.querySelector('.lx-strip-rows')).toBeNull()
  const line = head?.textContent
  await act(async () => (head as unknown as HTMLElement).click())
  const rows = [...box.querySelectorAll('.lx-strip-rows > li')].map((row) => ({
    name: row.querySelector('.lx-strip-name')?.textContent,
    time: row.querySelector('.lx-strip-time')?.textContent,
  }))
  await act(async () => root.unmount())
  box.remove()
  return { line, rows }
}

test('the subagents unfold as a tree, each with its time', async () => {
  const { line, rows } = await unfolded(
    <SubagentsProvider session="s1" all={[agent('a', null), agent('b', 'a')]} items={[]}>
      <AgentsStrip />
    </SubagentsProvider>,
  )
  expect(line).toContain('task of')
  expect(rows.map((row) => row.name)).toEqual(['a', 'b'])
  for (const row of rows) expect(row.time).toStartWith('2h')
})

test('the background work unfolds with each time, its subagents left out', async () => {
  const session = {
    items: [],
    background: [work('dev', 'terminal'), work('explore', 'subagent'), work('watch', 'terminal')],
  } as unknown as SessionView
  const { line, rows } = await unfolded(<BackgroundStrip session={session} />)
  expect(line).toContain('2 in background')
  expect(rows.map((row) => row.name)).toEqual(['run dev', 'run watch'])
  for (const row of rows) expect(row.time).toStartWith('2h')
})
