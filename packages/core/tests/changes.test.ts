/**
 * Reviewing and undoing tools' changes from the files as they are now: several tools' changes
 * in one diff editor, each file from before its first landed change to after its last pending
 * one; one change put back as an edit that is written only while the file is still as read.
 */
import { describe, expect, test } from 'bun:test'

import type { Item } from '@localix-code/contracts'
import { itemId } from '@localix-code/contracts'

import { Disk } from './support/disk.ts'
import { Driver, must, SID } from './support/driver.ts'
import { pageResult, update } from './support/fixtures.ts'

const FIRST = must(itemId('call-1'))
const SECOND = must(itemId('call-2'))
const ADD = must(itemId('call-3'))

const A_TWO = '@@ -1,2 +1,2 @@\n one\n-two\n+TWO\n'
const A_ONE = '@@ -1,2 +1,2 @@\n-one\n+ONE\n TWO\n'
const B_Y = '@@ -1 +1 @@\n-x\n+y\n'

function patch(path: string, hunks: string): string {
  return `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n${hunks}`
}

function opened(): Driver {
  const driver = new Driver().ready()
  driver.intent({ type: 'session.open', id: SID })
  driver.answer('session/resume', pageResult([]))
  return driver
}

interface Change {
  readonly path: string
  readonly operation: string
  readonly text: string
}

function tool(driver: Driver, id: string, status: string, changes: readonly Change[]): void {
  driver.line(
    update({
      sessionUpdate: 'tool_call_update',
      toolCallId: id,
      title: `Edit ${id}`,
      kind: 'edit',
      status,
      content: [
        {
          type: 'diff',
          changes: changes.map(({ path, operation }) => ({ operation, path: `/w/${path}` })),
          patch: { format: 'git_patch', text: changes.map((change) => change.text).join('') },
        },
      ],
    }),
  )
}

/** Two landed edits of a.ts, then a pending one of b.ts. */
function edited(): Driver {
  const driver = opened()
  tool(driver, 'call-1', 'completed', [
    { path: 'a.ts', operation: 'modify', text: patch('a.ts', A_TWO) },
  ])
  tool(driver, 'call-2', 'pending', [
    { path: 'a.ts', operation: 'modify', text: patch('a.ts', A_ONE) },
    { path: 'b.ts', operation: 'modify', text: patch('b.ts', B_Y) },
  ])
  return driver
}

/** The files of a call the view says were put back. */
const undoneOf = (driver: Driver, call: Item['id']) => {
  const item = driver.view.open[SID]?.items.find((each) => each.id === call)
  return item && 'undone' in item ? item.undone : undefined
}

const notices = (driver: Driver) =>
  (driver.view.open[SID]?.items ?? []).filter(
    (item): item is Extract<Item, { kind: 'notice' }> => 'level' in item,
  )

describe('changes.open', () => {
  test('a turn: each file once, before its landed changes to after its pending ones', () => {
    const driver = edited()
    tool(driver, 'call-2', 'completed', [])
    const disk = new Disk(driver, { '/w/a.ts': 'ONE\nTWO\n', '/w/b.ts': 'y\n' })
    driver.intent({ type: 'changes.open', session: SID, tools: [SECOND, FIRST] })
    const shown = disk.serve().find((effect) => effect.kind === 'changes')
    expect(shown).toEqual({
      kind: 'changes',
      title: `Changes in ${driver.view.open[SID]?.title}`,
      files: [
        { path: '/w/a.ts', before: 'one\ntwo\n', after: 'ONE\nTWO\n' },
        { path: '/w/b.ts', before: 'x\n', after: 'y\n' },
      ],
    })
  })

  test('a pending change is applied forward; one tool is titled by the tool', () => {
    const driver = edited()
    const disk = new Disk(driver, { '/w/a.ts': 'one\nTWO\n', '/w/b.ts': 'x\n' })
    driver.intent({ type: 'changes.open', session: SID, tools: [SECOND] })
    expect(disk.serve().find((effect) => effect.kind === 'changes')).toEqual({
      kind: 'changes',
      title: 'Edit call-2',
      files: [
        { path: '/w/a.ts', before: 'one\nTWO\n', after: 'ONE\nTWO\n' },
        { path: '/w/b.ts', before: 'x\n', after: 'y\n' },
      ],
    })
  })

  test('a file whose patches no longer apply shows each patch’s hunks', () => {
    const driver = edited()
    const disk = new Disk(driver, { '/w/a.ts': 'rewritten\n', '/w/b.ts': 'x\n' })
    driver.intent({ type: 'changes.open', session: SID, tools: [FIRST, SECOND] })
    const shown = disk.serve().find((effect) => effect.kind === 'changes')
    expect(shown && 'files' in shown ? shown.files : []).toEqual([
      { path: '/w/a.ts', before: 'one\ntwo\n', after: 'one\nTWO\n' },
      { path: '/w/a.ts', before: 'one\nTWO\n', after: 'ONE\nTWO\n' },
      { path: '/w/b.ts', before: 'x\n', after: 'y\n' },
    ])
  })

  test('tools with no changes open nothing', () => {
    const driver = opened()
    const effects = driver.intent({ type: 'changes.open', session: SID, tools: [FIRST] })
    expect(effects.some((effect) => effect.kind === 'read')).toBe(false)
  })
})

describe('change.undo', () => {
  test('two tools of a turn edited one file: the undo restores the text before both', () => {
    const driver = edited()
    tool(driver, 'call-2', 'completed', [])
    const disk = new Disk(driver, { '/w/a.ts': 'ONE\nTWO\n' })
    driver.intent({ type: 'change.undo', session: SID, tools: [SECOND, FIRST], path: '/w/a.ts' })
    const writes = disk.serve().filter((effect) => effect.kind === 'write')
    expect(writes).toMatchObject([{ expected: 'ONE\nTWO\n', text: 'one\ntwo\n' }])
    expect(disk.text('/w/a.ts')).toBe('one\ntwo\n')
  })

  test('a diff of two tools spans before the first to after the last; others are ignored', () => {
    const driver = edited()
    tool(driver, 'call-2', 'completed', [])
    const disk = new Disk(driver, { '/w/a.ts': 'ONE\nTWO\n' })
    const tools = [SECOND, ADD, FIRST]
    driver.intent({ type: 'diff.open', session: SID, tools, path: '/w/a.ts' })
    expect(disk.serve().find((effect) => effect.kind === 'diff')).toEqual({
      kind: 'diff',
      path: '/w/a.ts',
      title: 'a.ts (2 changes)',
      before: 'one\ntwo\n',
      after: 'ONE\nTWO\n',
    })
  })

  test('a landed change is undone on the file now and written as one edit', () => {
    const driver = edited()
    const disk = new Disk(driver, { '/w/a.ts': 'one\nTWO\n' })
    driver.intent({ type: 'change.undo', session: SID, tools: [FIRST], path: '/w/a.ts' })
    const effects = disk.serve()
    expect(effects.find((effect) => effect.kind === 'write')).toMatchObject({
      path: '/w/a.ts',
      expected: 'one\nTWO\n',
      text: 'one\ntwo\n',
    })
    expect(disk.text('/w/a.ts')).toBe('one\ntwo\n')
    expect(notices(driver).map((item) => [item.level, item.text])).toEqual([
      ['info', 'Restored a.ts.'],
    ])
  })

  test('a file changed between the read and the write is left alone, and said so', () => {
    const driver = edited()
    const disk = new Disk(driver, { '/w/a.ts': 'one\nTWO\n' })
    driver.intent({ type: 'change.undo', session: SID, tools: [FIRST], path: '/w/a.ts' })
    const read = driver.effects.find((effect) => effect.kind === 'read')
    driver.event({
      kind: 'file',
      request: read && 'request' in read ? read.request : -1,
      text: 'one\nTWO\n',
    })
    disk.edit('/w/a.ts', 'one\nTWO\nthree\n')
    disk.serve()
    expect(disk.text('/w/a.ts')).toBe('one\nTWO\nthree\n')
    expect(notices(driver).map((item) => item.level)).toEqual(['warning'])
    expect(undoneOf(driver, FIRST)).toBeUndefined()
  })

  test('a patch that no longer applies writes nothing', () => {
    const driver = edited()
    const disk = new Disk(driver, { '/w/a.ts': 'rewritten\n' })
    driver.intent({ type: 'change.undo', session: SID, tools: [FIRST], path: '/w/a.ts' })
    expect(disk.serve().some((effect) => effect.kind === 'write')).toBe(false)
    expect(notices(driver)).toMatchObject([
      { level: 'warning', text: 'a.ts has changed since “Edit call-1”; nothing was undone.' },
    ])
    expect(undoneOf(driver, FIRST)).toBeUndefined()
  })

  test('a created file or a change not landed is not undone', () => {
    const driver = edited()
    tool(driver, 'call-3', 'completed', [
      {
        path: 'n.ts',
        operation: 'add',
        text: 'diff --git a/n.ts b/n.ts\nnew file mode 100644\n--- /dev/null\n+++ b/n.ts\n@@ -0,0 +1 @@\n+hi\n',
      },
    ])
    driver.intent({ type: 'change.undo', session: SID, tools: [ADD], path: '/w/n.ts' })
    driver.intent({ type: 'change.undo', session: SID, tools: [SECOND], path: '/w/b.ts' })
    expect(driver.effects.some((effect) => effect.kind === 'read')).toBe(false)
    expect(notices(driver).map((item) => item.level)).toEqual(['info', 'info'])
  })
})

describe('what comes of an undo', () => {
  test('each call says its file was put back, and still does once more is told of it', () => {
    const driver = edited()
    tool(driver, 'call-2', 'completed', [])
    const disk = new Disk(driver, { '/w/a.ts': 'ONE\nTWO\n' })
    driver.intent({ type: 'change.undo', session: SID, tools: [SECOND, FIRST], path: '/w/a.ts' })
    expect(undoneOf(driver, FIRST)).toBeUndefined()
    disk.serve()
    expect(undoneOf(driver, FIRST)).toEqual(['/w/a.ts'])
    tool(driver, 'call-2', 'completed', [])
    expect(undoneOf(driver, SECOND)).toEqual(['/w/a.ts'])
  })

  test('an undo asked again while the first is on its way is one undo', () => {
    const driver = edited()
    const disk = new Disk(driver, { '/w/a.ts': 'one\nTWO\n' })
    driver.intent({ type: 'change.undo', session: SID, tools: [FIRST], path: '/w/a.ts' })
    driver.intent({ type: 'change.undo', session: SID, tools: [FIRST], path: '/w/a.ts' })
    disk.serve()
    expect(notices(driver).map((item) => item.text)).toEqual(['Restored a.ts.'])
  })
})
