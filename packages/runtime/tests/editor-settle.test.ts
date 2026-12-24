/**
 * The implicit editor settling on one replaced timeout and posting only a change, and the files
 * active this run kept newest first.
 */
import { describe, expect, test } from 'bun:test'

import type { ActiveEditor } from '@localix-code/contracts'

import { EditorSettle, pushRecent } from '../src/editor-settle.ts'
import type { Scheduler } from '../src/mentions/budget.ts'

function fakeScheduler() {
  const pending = new Set<() => void>()
  let sets = 0
  const scheduler: Scheduler = {
    set: (run) => {
      sets += 1
      pending.add(run)
      return () => pending.delete(run)
    },
  }
  const flush = (): void => {
    const runs = [...pending]
    pending.clear()
    for (const run of runs) run()
  }
  return { scheduler, flush, pending: () => pending.size, sets: () => sets }
}

const editor = (path: string, selection: ActiveEditor['selection'] = null): ActiveEditor => ({
  path,
  label: path,
  language: 'typescript',
  selection,
})

describe('EditorSettle', () => {
  test('a burst of changes keeps one timeout and posts the last state once', () => {
    const clock = fakeScheduler()
    const posted: (ActiveEditor | null)[] = []
    const settle = new EditorSettle((value) => posted.push(value), clock.scheduler)
    let now = editor('/a.ts')
    for (const path of ['/a.ts', '/b.ts', '/c.ts']) {
      now = editor(path)
      settle.changed(() => now)
      expect(clock.pending()).toBe(1)
    }
    clock.flush()
    expect(posted).toEqual([editor('/c.ts')])
    expect(settle.current()).toEqual(editor('/c.ts'))
  })

  test('the same state again posts nothing; a new selection does', () => {
    const clock = fakeScheduler()
    const posted: (ActiveEditor | null)[] = []
    const settle = new EditorSettle((value) => posted.push(value), clock.scheduler)
    settle.seed(editor('/a.ts'))
    settle.changed(() => editor('/a.ts'))
    clock.flush()
    settle.changed(() => editor('/a.ts', { start: 2, end: 4 }))
    clock.flush()
    settle.changed(() => null)
    clock.flush()
    expect(posted).toEqual([editor('/a.ts', { start: 2, end: 4 }), null])
  })

  test('recent files: newest first, each once, bounded', () => {
    expect(pushRecent(['/b', '/a'], '/a')).toEqual(['/a', '/b'])
    expect(pushRecent(['/b', '/c'], '/a', 2)).toEqual(['/a', '/b'])
  })
})
