/**
 * What a call's line says: the agent's own words for a command, what a search looked for, a file by
 * its folder and name, a server's tool by what it does, and one fact at the line's end.
 */
import { expect, test } from 'bun:test'

import { chainFace, summarize, toolSubject, toolTitle } from '../src/lib/tool-face.ts'
import { stepFact } from '../src/lib/step-facts.ts'
import { saysSomething, shortPath } from '../src/lib/tool-words.ts'
import { tool } from './support/items.ts'

const COMMAND = 'curl -sL https://data.example.com/card.md | head -60'

const run = (exit: { code: number | null; signal: string | null } | null, output = '') =>
  tool('r', {
    tool: 'execute',
    title: COMMAND,
    input: JSON.stringify({ command: COMMAND, description: 'Read the dataset card' }),
    body: [{ kind: 'terminal', terminal: 't', command: COMMAND, cwd: null, output, exit }],
  })

const said = (call: ReturnType<typeof tool>, cwd: string | null = '/w') => {
  const subject = toolSubject(call, cwd)
  return [toolTitle(call, subject), subject]
}

test('a command is called by what the agent says it is for, and by itself where it says nothing', () => {
  expect(said(run(null))).toEqual(['Read the dataset card', ''])
  const bare = tool('b', { tool: 'execute', title: COMMAND, input: `{"command":"${COMMAND}"}` })
  expect(said(bare)).toEqual(['Run', COMMAND])
})

test('a search is called by what it looked for, not by where', () => {
  const search = tool('s', {
    tool: 'search',
    title: 'grep "TODO" src',
    input: JSON.stringify({ path: '/w/src', pattern: 'TODO' }),
    locations: [{ path: '/w/src', line: null }],
  })
  expect(said(search)).toEqual(['Search', 'TODO'])
})

test('a file is named once', () => {
  const edit = { title: 'Edit a.ts', locations: [{ path: '/w/src/a.ts', line: 3 }] }
  expect(said(tool('e', { tool: 'edit', ...edit }))).toEqual(['Edit', 'src/a.ts'])
  expect(shortPath('packages/ui/src/session/tools/tool-body.tsx')).toBe('tools/tool-body.tsx')
  expect(shortPath('retry.ts')).toBe('retry.ts')
})

test('a change of several files is called by how many, not by the first', () => {
  const file = { from: null, op: 'modify', added: 1, removed: 0, hunks: [] } as const
  const files = ['/w/src/a.ts', '/w/src/b.ts'].map((path) => ({ ...file, path }))
  const edit = { title: 'Edit a.ts', locations: [{ path: '/w/src/a.ts', line: 3 }] }
  expect(said(tool('e', { tool: 'edit', ...edit, body: [{ kind: 'diff', files }] }))).toEqual([
    'Edit',
    '2 files',
  ])
})

test("a server's tool is called by what it does, its server after it", () => {
  const issue = { tool: 'other', input: '{"team":"Sync"}' } as const
  expect(said(tool('m', { title: 'mcp__tracker__create_issue', ...issue }))).toEqual([
    'Create issue',
    'tracker',
  ])
  expect(said(tool('n', { title: 'tracker: create_issue', ...issue }))).toEqual([
    'Create issue',
    'tracker',
  ])
})

/** A server's or a harness's own tool, by its written name alone. */
const named = (title: string) => said(tool('t', { tool: 'other', title }))

test('a name written for a machine is read as words', () => {
  expect(named('mcp__claude_ai_Mailbox__MAILBOX_SEARCH_TOOLS')).toEqual([
    'Mailbox search tools',
    'Mailbox',
  ])
  expect(named('ToolSearch')[0]).toBe('Tool search')
  expect(named('TaskStop')[0]).toBe('Task stop')
  // A name of its own, and words already, stay as they are.
  expect(named('GitHub')[0]).toBe('GitHub')
  expect(named('Skill')[0]).toBe('Skill')
  expect(named('Open the page')[0]).toBe('Open the page')
})

test('a line of dashes says nothing, and is passed over for one that does', () => {
  expect(saysSomething('-----------')).toBe(false)
  expect(saysSomething('')).toBe(false)
  expect(saysSomething('готово')).toBe(true)
  const live = { ...run(null, 'epoch 2\n--------\n'), status: 'running' as const }
  const face = chainFace([{ kind: 'tool', tool: live, children: [] }], new Set(), null)
  expect(face).toMatchObject({ title: 'Read the dataset card', subject: 'epoch 2' })
})

test('one fact stands at the end: how it failed, what it changed, else how long it took', () => {
  const at = { startedAt: 1000, endedAt: 4600 }
  expect(stepFact({ ...run({ code: 0, signal: null }), ...at })).toEqual({ kind: 'time', ms: 3600 })
  expect(stepFact({ ...run({ code: 1, signal: null }), ...at })).toEqual({
    kind: 'failed',
    words: 'Exit 1',
  })
  expect(stepFact(run({ code: null, signal: 'SIGKILL' }))).toEqual({
    kind: 'failed',
    words: 'SIGKILL',
  })
  expect(stepFact(tool('f', { status: 'failed' }))).toEqual({ kind: 'failed', words: 'Failed' })
  expect(stepFact(tool('c', { status: 'cancelled' }))).toEqual({ kind: 'stopped' })
  const file = {
    path: '/w/a.ts',
    from: null,
    op: 'modify',
    added: 9,
    removed: 3,
    hunks: [],
  } as const
  const changed = tool('e', { tool: 'edit', body: [{ kind: 'diff', files: [file, file] }], ...at })
  expect(stepFact(changed)).toEqual({ kind: 'changed', added: 18, removed: 6 })
  expect(stepFact(tool('q', { startedAt: 0, endedAt: 300 }))).toBeNull()
})

test('a summary begins with what matters most: changes, then commands, then what was read', () => {
  const kinds = ['read', 'search', 'execute', 'other', 'edit'] as const
  expect(summarize(kinds.map((kind) => tool(kind, { tool: kind })))).toBe(
    'Edited 1 file, ran 1 command, used 1 tool, searched 1 pattern, read 1 file',
  )
})
