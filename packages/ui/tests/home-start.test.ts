/**
 * The new chat's start rows: only those that apply, in their order, with what they insert; the
 * problems' label; the keycaps; and, on a machine where no agent runs, the row that adds one.
 */
import { expect, test } from 'bun:test'

import type { HarnessView, WorkspaceView } from '@localix-code/contracts'
import { harnessId, OPTIONAL_HOST_INTENTS } from '@localix-code/contracts'

import { canStartChat, problemsLabel, startRows } from '../src/home/start-rows.ts'
import { keycaps } from '../src/lib/keycaps.ts'

/** A host that does everything optional. */
const ALL = OPTIONAL_HOST_INTENTS

const workspace = (errors: number, warnings: number, changes: number): WorkspaceView => ({
  folders: [
    { name: 'a', path: '/w/a' },
    { name: 'b', path: '/w/b' },
  ],
  problems: { errors, warnings },
  changes,
  git: null,
  gitKnown: true,
})

test('a quiet workspace with no editor: context, commands, history, the editor tab', () => {
  const rows = startRows({
    editor: null,
    label: null,
    workspace: workspace(0, 0, 0),
    inEditor: false,
    can: ALL,
    agent: true,
  })
  expect(rows.map((row) => row.id)).toEqual(['context', 'commands', 'history', 'editor'])
  expect(rows.map((row) => row.keys)).toEqual([['@'], ['/'], [], []])
})

test('every row that applies, in order, with what it inserts', () => {
  const rows = startRows({
    editor: { kind: 'file', path: '/w/a/x.ts', lines: null },
    label: 'x.ts',
    workspace: workspace(3, 2, 4),
    inEditor: true,
    can: ALL,
    agent: true,
  })
  expect(rows.map((row) => row.label)).toEqual([
    'Ask about x.ts',
    'Fix 3 errors and 2 warnings',
    'Review 4 changes',
    'Add context…',
    'Commands',
    'Session history',
  ])
  expect(rows.map((row) => row.action).slice(0, 3)).toEqual(['insert', 'fix', 'review'])
  expect(rows[0]?.parts).toEqual([
    { kind: 'ref', ref: { kind: 'file', path: '/w/a/x.ts', lines: null } },
  ])
  expect(rows[0]?.binding).toBe('localix.addSelection')
})

test('the problems label names only the kinds there are', () => {
  expect(problemsLabel(1, 0)).toBe('Fix 1 error')
  expect(problemsLabel(0, 2)).toBe('Fix 2 warnings')
})

test('keycaps read as the system draws them', () => {
  const binding = { key: 'ctrl+shift+alt+k', mac: 'ctrl+cmd+k' }
  expect(keycaps(binding, true)).toEqual(['⌃', '⌘', 'K'])
  expect(keycaps(binding, false)).toEqual(['Ctrl', 'Alt', 'Shift', 'K'])
})

test('a row whose action the host does not do is not shown', () => {
  const rows = startRows({
    editor: null,
    label: null,
    workspace: workspace(3, 2, 4),
    inEditor: false,
    can: [],
    agent: true,
  })
  expect(rows.map((row) => row.id)).toEqual(['context', 'commands', 'history'])
})

const idOf = (raw: string) =>
  harnessId(raw) ??
  (() => {
    throw new Error(raw)
  })()

const harness = (raw: string, state: HarnessView['state']): HarnessView => ({
  id: idOf(raw),
  name: raw,
  state,
  icon: null,
  source: 'installed',
  removable: true,
  signIn: [],
})

// A machine where no agent can run: a first prompt has nothing to start, and the daemon's
// "Refused: Invalid params" told the person nothing. The start page stays the same quiet list,
// and its last row opens Settings' Agents, never the agents' panel in the chat.
test('a chat starts only with an agent that runs; with none, the last row adds one', () => {
  expect(canStartChat([])).toBe(false)
  expect(canStartChat([harness('gone', 'missing')])).toBe(false)
  expect(canStartChat([harness('gone', 'missing'), harness('here', 'ready')])).toBe(true)
  expect(canStartChat([harness('old', 'outdated')])).toBe(true)
  const facts = {
    editor: null,
    label: null,
    workspace: workspace(0, 0, 0),
    inEditor: true,
    can: ALL,
  }
  const none = startRows({ ...facts, agent: false })
  expect(none.map((row) => row.id)).toEqual(['context', 'commands', 'history', 'agent'])
  expect(none.at(-1)).toMatchObject({ label: 'Add a Coding Agent…', action: 'agents' })
  expect(startRows({ ...facts, agent: true }).some((row) => row.id === 'agent')).toBe(false)
})
