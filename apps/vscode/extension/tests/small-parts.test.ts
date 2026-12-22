/**
 * The host's small pure parts: the status bar's text, the diff store's bound and URI query, the
 * lines a selection names, the persisted state read back, attachments and the editor's
 * settings and folders.
 */
import { describe, expect, test } from 'bun:test'

import type { HarnessId } from '@localix-code/contracts'
import { NOTHING_HELD } from '@localix-code/core'

import { attachAs, MAX_IMAGE_BYTES } from '../src/attach/attachment.ts'
import { selectionLines } from '../src/commands/selection.ts'
import { DiffStore, parseSideQuery } from '../src/diff/diff-store.ts'
import { decodePersisted } from '../src/persisted.ts'
import { statusText } from '../src/status/status-text.ts'
import { countProblems, NO_COUNTS, readWorkspace } from '../src/workspace-info.ts'

const quiet = {
  running: 0,
  waiting: 0,
  background: 0,
  limit: null,
  plans: [],
  settled: false,
} as const

describe('statusText', () => {
  test('waiting questions come first and turn the item to a warning', () => {
    const limit = {
      harness: 'claude' as HarnessId,
      state: 'ok',
      label: '5h',
      percent: 41.6,
      resetsAt: null,
    } as const
    const view = statusText(
      { phase: 'ready', ...quiet, running: 2, waiting: 1, limit },
      NOTHING_HELD,
    )
    const near = { ...limit, percent: 95 }
    expect(statusText({ phase: 'ready', ...quiet, limit: near }, NOTHING_HELD).tone).toBe('error')
    // Compact: the state's icon, the counts and the limit's figure; the words are the tooltip's.
    expect(view.text).toBe('$(comment-discussion) $(bell-dot) 1 $(sync~spin) 2 42%')
    expect(view.tone).toBe('warning')
    expect(view.summary).toContain('1 question waits for you')
    expect(view.label).toBe(
      'localixd is running · 1 question waits for you · 2 sessions running · plan limit 42%',
    )
  })

  test('agents that finished while no chat was on screen are counted, quietly', () => {
    const view = statusText({ phase: 'ready', ...quiet }, { asks: 0, finished: 2 })
    expect(view.text).toBe('$(comment-discussion) $(check) 2')
    expect(view.tone).toBe('normal')
    expect(view.summary).toContain('2 agents finished')
    expect(statusText({ phase: 'ready', ...quiet }, NOTHING_HELD).text).toBe(
      '$(comment-discussion)',
    )
  })

  // localixd not published for this system is a fact, not a fault: the item stays plain.
  test('a system localixd does not run on yet is plain, not a warning', () => {
    expect(statusText({ phase: 'missing', ...quiet, settled: true }, NOTHING_HELD)).toMatchObject({
      text: '$(info)',
      summary: '**localixd does not run on this system yet**',
      tone: 'normal',
    })
    expect(statusText({ phase: 'missing', ...quiet }, NOTHING_HELD).tone).toBe('warning')
  })

  test('a failed daemon is an error; a quiet one is plain', () => {
    expect(statusText({ phase: 'failed', ...quiet }, NOTHING_HELD).tone).toBe('error')
    expect(statusText({ phase: 'ready', ...quiet }, NOTHING_HELD)).toMatchObject({
      text: '$(comment-discussion)',
      tone: 'normal',
    })
  })
})

describe('DiffStore', () => {
  test('keeps the newest diffs only', () => {
    const store = new DiffStore(2)
    const first = store.put('a', 'b')
    const second = store.put('c', 'd')
    const third = store.put('e', 'f')
    expect(store.get(first, 'before')).toBeNull()
    expect(store.get(second, 'after')).toBe('d')
    expect(store.get(third, 'before')).toBe('e')
  })

  test('the query names a number and a side, nothing else', () => {
    expect(parseSideQuery('3:after')).toEqual({ id: 3, side: 'after' })
    expect(parseSideQuery('3:middle')).toBeNull()
    expect(parseSideQuery('x:before')).toBeNull()
  })
})

describe('selectionLines', () => {
  test('1-based, inclusive; an end at a line start leaves that line out', () => {
    expect(selectionLines({ line: 4, character: 2 }, { line: 4, character: 2 })).toEqual({
      start: 5,
      end: 5,
    })
    expect(selectionLines({ line: 0, character: 0 }, { line: 3, character: 0 })).toEqual({
      start: 1,
      end: 3,
    })
    expect(selectionLines({ line: 0, character: 0 }, { line: 3, character: 1 })).toEqual({
      start: 1,
      end: 4,
    })
  })
})

describe('decodePersisted', () => {
  test('a well-formed value comes back; anything else is null', () => {
    const value = {
      routes: { sidebar: { kind: 'session', session: 's1' }, 'panel-x': { kind: 'home' } },
      open: [{ id: 's1', cwd: '/w', cursor: null }],
    }
    expect(decodePersisted(value)).toEqual(value as never)
    expect(decodePersisted(undefined)).toBeNull()
    expect(decodePersisted({ routes: { a: { kind: 'other' } }, open: [] })).toBeNull()
  })
})

describe('attachAs', () => {
  test('a small image as an image, a big one or any other file by path', () => {
    expect(attachAs('/a/Shot.PNG', 10)).toEqual({ as: 'image', mime: 'image/png' })
    expect(attachAs('/a/shot.png', MAX_IMAGE_BYTES + 1)).toEqual({ as: 'file' })
    expect(attachAs('/a/notes.md', 10)).toEqual({ as: 'file' })
    expect(attachAs('/a/.png', 10)).toEqual({ as: 'file' })
  })
})

describe('workspace info', () => {
  test('only local folders', () => {
    const folders = [
      { name: 'shop', uri: { scheme: 'file', fsPath: '/w/shop' } },
      { name: 'remote', uri: { scheme: 'vscode-remote', fsPath: '/r' } },
    ]
    expect(readWorkspace(folders)).toEqual({
      folders: [{ name: 'shop', path: '/w/shop' }],
      ...NO_COUNTS,
    })
    expect(readWorkspace(undefined)).toEqual({ folders: [], ...NO_COUNTS })
  })

  test('problems inside the folders and distinct changed paths', () => {
    const files = [
      { path: '/w/shop/a.ts', errors: 2, warnings: 1 },
      { path: '/w/shopping/b.ts', errors: 5, warnings: 5 },
      { path: '/w/shop', errors: 0, warnings: 1 },
    ]
    expect(countProblems(files, ['/w/shop'])).toEqual({ errors: 2, warnings: 2 })
    expect(countProblems(files, [])).toEqual({ errors: 0, warnings: 0 })
  })
})
