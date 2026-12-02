/**
 * A long picker's filter: every word must match the name, the description, the id or the group,
 * and the entries keep their order, so each stays under its group's heading.
 */
import { expect, test } from 'bun:test'

import type { ListEntry } from '../src/controls/option-list.tsx'
import { filterEntries } from '../src/controls/option-list.tsx'

const entry = (id: string, label: string, group: string, detail?: string): ListEntry => ({
  id,
  label,
  group,
  ...(detail === undefined ? {} : { detail }),
})

const ENTRIES = [
  entry('claude-acp/sonnet', 'Sonnet', 'Claude Code', 'Fast and smart'),
  entry('claude-acp/opus', 'Opus', 'Claude Code'),
  entry('codex-acp/gpt-5/high', 'gpt-5 (high)', 'Codex'),
  entry('opencode/openrouter/claude-sonnet-5-5', 'Claude Sonnet 5.5 · openrouter', 'opencode'),
]

test('an empty query keeps every entry', () => {
  expect(filterEntries(ENTRIES, '  ')).toBe(ENTRIES)
})

test('words match names, ids, descriptions and groups, in order', () => {
  expect(filterEntries(ENTRIES, 'sonnet').map((e) => e.id)).toEqual([
    'claude-acp/sonnet',
    'opencode/openrouter/claude-sonnet-5-5',
  ])
  expect(filterEntries(ENTRIES, 'codex high').map((e) => e.id)).toEqual(['codex-acp/gpt-5/high'])
  expect(filterEntries(ENTRIES, 'smart').map((e) => e.id)).toEqual(['claude-acp/sonnet'])
  expect(filterEntries(ENTRIES, 'nothing')).toEqual([])
})
