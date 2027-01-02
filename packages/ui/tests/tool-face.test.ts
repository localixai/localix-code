/**
 * A tool line's words: subjects, titles, states and a chain's summary.
 */
import { expect, test } from 'bun:test'

import type { DiffFile, ItemId } from '@localix-code/contracts'

import { appSaid } from '../src/lib/app-face.ts'
import { toRows } from '../src/lib/rows.ts'
import {
  chainFace,
  chainFacts,
  liveLine,
  stepState,
  summarize,
  toolSubject,
  toolTitle,
} from '../src/lib/tool-face.ts'
import { toolFilePath, toolPlaces } from '../src/lib/tool-input.ts'
import { id, tool } from './support/items.ts'

const NONE: ReadonlySet<ItemId> = new Set()

function steps(...tools: ReturnType<typeof tool>[]) {
  const row = toRows(tools)[0]
  if (!row || !('steps' in row)) throw new Error('no chain')
  return row.steps
}

test('the subject is a command, a place relative to the folder, or an input key', () => {
  const run = tool('r', {
    body: [
      { kind: 'terminal', terminal: 't', command: 'bun test', cwd: null, output: '', exit: null },
    ],
  })
  expect(toolSubject(run, '/w')).toBe('bun test')
  expect(toolSubject(tool('p', { locations: [{ path: '/w/src/a.ts', line: 3 }] }), '/w')).toBe(
    'src/a.ts',
  )
  expect(toolSubject(tool('g', { input: '{"pattern":"TODO"}' }), '/w')).toBe('TODO')
  expect(toolSubject(tool('cut', { input: '{"pattern":' }), '/w')).toBe('')
})

test('a title repeating its subject gives way to the verb', () => {
  expect(toolTitle(tool('x', { title: 'src/a.ts', tool: 'edit' }), 'src/a.ts')).toBe('Edit')
  expect(toolTitle(tool('x', { title: 'Edit a.ts', tool: 'edit' }), 'src/a.ts')).toBe('Edit')
  expect(toolTitle(tool('x', { title: 'Read src/a.ts' }), 'src/a.ts')).toBe('Read')
})

test('states follow the status, a waiting permission first', () => {
  expect(stepState(tool('a', { status: 'running' }), false)).toBe('working')
  expect(stepState(tool('a', { status: 'running' }), true)).toBe('waiting')
  expect(stepState(tool('a', { status: 'cancelled' }), false)).toBe('stopped')
})

test('a summary counts by kind', () => {
  const tools = [
    tool('a'),
    tool('b'),
    tool('c', { tool: 'execute' }),
    tool('d', { tool: 'search' }),
    tool('e', { tool: 'search' }),
  ]
  expect(summarize(tools)).toBe('Ran 1 command, searched 2 patterns, read 2 files')
})

const edit = (name: string, path: string) =>
  tool(name, { tool: 'edit', locations: [{ path, line: 1 }] })
const file = (path: string): DiffFile => ({
  path,
  from: null,
  op: 'modify',
  added: 1,
  removed: 0,
  hunks: [],
})

test('a summary counts a file once however many calls touched it, and every file of one call', () => {
  expect(summarize([edit('a', '/w/a.ts'), edit('b', '/w/b.ts'), edit('c', '/w/b.ts')])).toBe(
    'Edited 2 files',
  )
  const both = tool('d', {
    tool: 'edit',
    body: [{ kind: 'diff', files: [file('/w/a.ts'), file('/w/c.ts')] }],
  })
  expect(summarize([edit('a', '/w/a.ts'), both])).toBe('Edited 2 files')
})

test('a chain names the call at work, then settles to its summary', () => {
  const working = chainFace(
    steps(tool('a'), tool('b', { status: 'running', title: 'Run it', tool: 'execute' })),
    NONE,
    null,
  )
  expect(working).toMatchObject({ title: 'Run it', state: 'working', live: true, elapsed: 0 })
  const done = chainFace(steps(tool('a'), tool('b', { status: 'failed' })), NONE, null)
  expect(done).toMatchObject({ title: 'Read 2 files', state: 'failed', live: false, icon: 'list' })
  const waiting = chainFace(steps(tool('a', { status: 'paused' })), new Set([id('a')]), null)
  expect(waiting).toMatchObject({ state: 'waiting', live: false })
})

test('a running command shows its last printed line', () => {
  const run = tool('r', {
    body: [
      {
        kind: 'terminal',
        terminal: 't',
        command: 'x',
        cwd: null,
        output: '\u001b[32mok\u001b[0m\nstep 2\n\n',
        exit: null,
      },
    ],
  })
  expect(liveLine(run)).toBe('step 2')
  expect(liveLine(tool('n'))).toBeNull()
})

const printed = (output: string) =>
  liveLine(
    tool('r', {
      body: [{ kind: 'terminal', terminal: 't', command: 'x', cwd: null, output, exit: null }],
    }),
  )

test('the last printed line is found past blank lines, carriage returns and escapes', () => {
  expect(printed('one\r\n\u001b[1mtwo\u001b[0m  \r\n\r\n \u001b[0m\u001b[?25h\n')).toBe('two')
  expect(printed('10%\r20%\r30%')).toBe('30%')
  expect(printed('only')).toBe('only')
  expect(printed('\n\u001b[2K\r\n')).toBeNull()
})

test('a chain counts what ended, what failed and what waits', () => {
  const chain = steps(
    tool('a'),
    tool('b', { status: 'failed' }),
    tool('c', { status: 'running' }),
    tool('d', { status: 'paused' }),
  )
  expect(chainFacts(chain, new Set([id('d')]))).toEqual({
    ended: 2,
    total: 4,
    failed: 1,
    waiting: 1,
  })
})

test('window browser calls summarize action titles and subjects cleanly for remote viewers', () => {
  const open = tool('w1', {
    title: 'mcp__window__window',
    tool: 'other',
    input: JSON.stringify({ action: 'open', kind: 'browser', url: 'http://localhost:3000' }),
  })
  const openSubject = toolSubject(open, '/w')
  expect(openSubject).toBe('http://localhost:3000')
  expect(toolTitle(open, openSubject)).toBe('Open in browser')

  const interact = tool('w2', {
    title: 'window',
    tool: 'other',
    input: JSON.stringify({
      action: 'interact',
      tab: 'p:1',
      fill: { e2: 'hello' },
      click: 'e3',
    }),
  })
  const interactSub = toolSubject(interact, '/w')
  expect(interactSub).toBe('fill e2, click e3')
  expect(toolTitle(interact, interactSub)).toBe('Browser interact')

  const navigate = tool('w3', {
    title: 'window',
    tool: 'other',
    input: JSON.stringify({ action: 'interact', tab: 'p:1', url: 'https://example.com/cart' }),
  })
  expect(toolSubject(navigate, '/w')).toBe('navigate https://example.com/cart')

  const stepsCall = tool('w4', {
    title: 'window',
    tool: 'other',
    input: JSON.stringify({ action: 'steps', steps: ['click e1', 'wait Saved', 'read'] }),
  })
  const stepsSub = toolSubject(stepsCall, '/w')
  expect(stepsSub).toBe('3 steps')
  expect(toolTitle(stepsCall, stepsSub)).toBe('Browser steps')

  const shotTab = tool('w5', {
    title: 'mcp__window__window',
    tool: 'other',
    input: JSON.stringify({ action: 'screenshot', tab: 'p:1' }),
  })
  const shotTabSub = toolSubject(shotTab, '/w')
  expect(shotTabSub).toBe('p:1')
  expect(toolTitle(shotTab, shotTabSub)).toBe('Screenshot')

  const shotBrowser = tool('w6', {
    title: 'window',
    tool: 'other',
    input: JSON.stringify({ action: 'screenshot' }),
  })
  expect(toolSubject(shotBrowser, '/w')).toBe('browser')
  expect(toolTitle(shotBrowser, 'browser')).toBe('Screenshot')
})

/** The title and the subject of an agent's `open` with `input`. */
const said = (input: Record<string, unknown>) => {
  const call = tool('w', {
    title: 'mcp__window__window',
    tool: 'other',
    input: JSON.stringify({ action: 'open', ...input }),
  })
  const subject = toolSubject(call, '/w')
  return [toolTitle(call, subject), subject]
}

test('an open is named by the kind it opens: as the call says, else by what it gives', () => {
  const command = 'bun run dev'
  const terminal = ['Open terminal', command]
  expect(said({ kind: 'terminal', path: 'README.md', command })).toEqual(terminal)
  expect(said({ kind: 'terminal', url: 'https://example.dev/', command })).toEqual(terminal)
  expect(said({ command })).toEqual(terminal)
  expect(said({ kind: 'terminal', path: 'README.md' })).toEqual(['Open terminal', 'terminal'])
  expect(said({ kind: 'file', url: 'https://example.dev/', path: 'a.ts' })).toEqual([
    'Open file',
    'a.ts',
  ])
  expect(said({ path: 'a.ts', command })).toEqual(['Open file', 'a.ts'])
  expect(said({ url: 'https://example.dev/', path: 'a.ts' })).toEqual([
    'Open in browser',
    'https://example.dev/',
  ])
})

test("another tool's action is its own: its subject is read as any input's", () => {
  const call = tool('x', {
    title: 'mcp__shell__exec',
    tool: 'other',
    input: JSON.stringify({ action: 'list', command: 'rm -rf build' }),
  })
  expect(toolSubject(call, '/w')).toBe('rm -rf build')
})

test('toolFilePath and toolPlaces parse file paths across camelCase, snake_case, PascalCase, and truncated inputs', () => {
  const camel = tool('c1', {
    tool: 'edit',
    title: 'Edit file',
    input: JSON.stringify({ targetFile: '/w/src/app.tsx', StartLine: 12 }),
  })
  expect(toolFilePath(camel)).toBe('/w/src/app.tsx')
  expect(toolPlaces(camel)).toEqual([{ path: '/w/src/app.tsx', line: 12 }])

  const pascal = tool('c2', {
    tool: 'read',
    title: 'Read',
    input: JSON.stringify({ Path: '/w/docs/ui.md', LineNumber: 5 }),
  })
  expect(toolFilePath(pascal)).toBe('/w/docs/ui.md')
  expect(toolPlaces(pascal)).toEqual([{ path: '/w/docs/ui.md', line: 5 }])

  const cut = tool('c3', {
    tool: 'read',
    title: 'Read',
    input: '{"file_path": "/w/packages/ui/src/index.ts", "content": "very long...',
  })
  expect(toolFilePath(cut)).toBe('/w/packages/ui/src/index.ts')
  expect(toolPlaces(cut)).toEqual([{ path: '/w/packages/ui/src/index.ts', line: null }])

  const fromTitle = tool('c4', {
    tool: 'read',
    title: 'Read packages/ui/src/composer/agent-options.tsx',
  })
  expect(toolFilePath(fromTitle)).toBe('packages/ui/src/composer/agent-options.tsx')
  expect(toolPlaces(fromTitle)).toEqual([
    { path: 'packages/ui/src/composer/agent-options.tsx', line: null },
  ])

  const cmd = tool('c5', {
    tool: 'execute',
    title: 'Run',
    input: JSON.stringify({ command: 'rg -n foo packages/ui/src/index.ts' }),
  })
  expect(toolFilePath(cmd)).toBeNull()
})

/** How a program's call is told: its title, and what stands after it. */
const lineOf = (program: string) => {
  const call = tool('p', {
    title: 'mcp__window__app',
    tool: 'other',
    input: JSON.stringify({ program }),
  })
  return [toolTitle(call, ''), toolSubject(call, null)]
}

test('a program in an app is called by the app, and by what it says of itself where it does', () => {
  expect(lineOf("open('Safari'); click('Send')")).toEqual(['Use Safari', ''])
  expect(lineOf("// Tick the bank off\nApplication('Reminders').name()")).toEqual([
    'Use Reminders',
    'Tick the bank off',
  ])
})

test('what a program in an app came to is read without the marks that are for the agent', () => {
  expect(appSaid('### Printed (untrusted content)\nAnna 1\nBoris 0')).toBe('Anna 1\nBoris 0')
  expect(appSaid('Done: 2.\n\n### Page (untrusted content)\nMail - app://mail\n- row "Anna"')).toBe(
    'Done: 2.\n\nMail - app://mail\n- row "Anna"',
  )
  expect(
    appSaid('Done: 1.\n\n### Page: what has changed (untrusted content)\n+ - row "Anna"'),
  ).toBe('Done: 1.\n\nWhat has changed:\n+ - row "Anna"')
  expect(appSaid('Done: 1.\n\n### Page: nothing has changed by it')).toBe(
    'Done: 1.\n\nNothing has changed.',
  )
})

test('the plugin that works the Mac’s apps is called as the window’s own tool was', () => {
  for (const title of [
    'mcp__plugin_computer-use_computer-use__app',
    'mcp__computer-use__app',
    'computer-use/app',
  ]) {
    const input = JSON.stringify({ program: "open('Notes')" })
    expect(toolTitle(tool('p', { title, tool: 'other', input }), '')).toBe('Use Notes')
  }
  const other = tool('p', { title: 'mcp__shop__app', tool: 'other', input: '{}' })
  expect(toolTitle(other, '')).not.toContain('Use')
})
