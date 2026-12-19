/**
 * Plan Usage, a page of Settings drawn as Settings is: each agent that reports is a group named
 * for it (its plan and account under the name), each of its windows a row of the group, the
 * window's name over when it resets, then its share and a short meter at the row's end. It is
 * never blank: an agent whose plan is read but has not said its windows yet (a fresh localixd,
 * before its next reply) is named as such, and one that cannot report says so.
 */
import { expect, test } from 'bun:test'
import type { AccountView, HarnessView, PlanUsage } from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'
import { renderToStaticMarkup } from 'react-dom/server'

import { PlanUsageBlock } from '../src/home/plan-usage.tsx'

const id = (raw: string) =>
  harnessId(raw) ??
  (() => {
    throw new Error('no id')
  })()
const harnesses = [
  { id: id('claude'), name: 'Claude Code' },
  { id: id('codex'), name: 'Codex' },
] as unknown as readonly HarnessView[]

const plan = (harness: string, fields: Partial<PlanUsage>): PlanUsage => ({
  harness: id(harness),
  state: 'ok',
  reason: null,
  windows: [],
  checkedAt: null,
  ...fields,
})

const drawn = (limits: readonly PlanUsage[]) =>
  renderToStaticMarkup(<PlanUsageBlock limits={limits} harnesses={harnesses} />)

test('an agent that has not said its windows yet is named, not left blank', () => {
  const html = drawn([plan('claude', {})])
  expect(html).toContain('Claude Code shows its plan usage after its next reply')
})

test('an agent that cannot report says so beside one that has not said yet', () => {
  const html = drawn([
    plan('claude', {}),
    plan('codex', { state: 'unavailable', reason: 'not-supported' }),
  ])
  expect(html).toContain('after its next reply')
  expect(html).toContain('Codex doesn’t report plan usage')
})

const account = (label: string, email: string | null = null): AccountView => ({
  label,
  active: true,
  email,
  name: null,
  organization: null,
})

test('each agent is a group named for it, with the plan and account it says under its name', () => {
  const window = { id: 'weekly', label: 'Weekly', percent: 69, resetsAt: null, seenAt: null }
  const html = renderToStaticMarkup(
    <PlanUsageBlock
      limits={[
        plan('claude', { windows: [window] }),
        plan('codex', { state: 'unavailable', reason: 'not-supported' }),
      ]}
      harnesses={harnesses}
      accounts={{
        [id('claude')]: [account('Claude Max', 'a@example.com')],
        [id('codex')]: [account('ChatGPT Plus')],
      }}
    />,
  )
  expect(html).toMatch(
    /<h2[^>]*class="lx-settings-section-title"[^>]*>.*lx-harness-icon.*Claude Code<\/span><\/span><\/h2>/,
  )
  expect(html).toContain('Claude Max · a@example.com')
  expect(html).toContain('Codex (ChatGPT Plus) doesn’t report plan usage')
})

test('a window is a row of Settings: its name over when it resets, its share and a meter', () => {
  const now = Date.now()
  const window = {
    id: 'weekly',
    label: 'Weekly',
    percent: 74,
    resetsAt: now + 3 * 24 * 60 * 60_000 + 9 * 60 * 60_000 + 60_000,
    seenAt: now,
  }
  const html = drawn([plan('claude', { windows: [window] })])
  // The row is the ui's one settings row, never a look of the page's own.
  expect(html).toMatch(/class="lx-setting lx-quota-row"[^>]*data-level="normal"/)
  expect(html).toMatch(/lx-setting-line">Weekly[^<]*</)
  expect(html).toMatch(/lx-setting-detail">Resets in 3d 9h</)
  expect(html).toContain('74%')
  expect(html).toMatch(/role="progressbar"[^>]*aria-valuenow="74"/)
  expect(html).not.toContain('remaining')
})

test('a window near its limit is toned by how full it is', () => {
  const full = { id: 'five', label: '5-hour', percent: 97, resetsAt: null, seenAt: null }
  const near = { id: 'weekly', label: 'Weekly', percent: 85, resetsAt: null, seenAt: null }
  const html = drawn([plan('claude', { windows: [full, near] })])
  expect(html).toContain('data-level="error"')
  expect(html).toContain('data-level="warning"')
})

test('with no agent reporting, the panel is one quiet line in the middle, as an empty place', () => {
  const html = drawn([plan('claude', { state: 'unavailable', reason: 'not-supported' })])
  expect(html).toContain('lx-panel-empty')
  expect(html).not.toContain('lx-settings-section')
  expect(html).toContain('Claude Code doesn’t report plan usage')
})

test('a window past its own reset shows no figure: what it held before says nothing of now', () => {
  const day = 24 * 60 * 60_000
  const html = drawn([
    plan('claude', {
      state: 'stale',
      windows: [
        {
          id: 'weekly',
          label: 'Weekly',
          percent: 88,
          resetsAt: Date.now() - 3 * day,
          seenAt: Date.now() - 4 * day,
        },
      ],
    }),
  ])
  expect(html).not.toContain('88%</')
  expect(html).not.toContain('Resets now')
  expect(html).toContain('Reset 3d ago; it was at 88% before')
  expect(html).toContain('data-level="normal"')
  expect(html).toContain('Last said 4d ago.')
})
