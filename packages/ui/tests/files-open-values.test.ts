/**
 * Values a newer localixd may add (protocol 5 makes what a client receives open): the
 * pages' files and Git parts draw them in a neutral way instead of failing or guessing a meaning.
 */
import { describe, expect, test } from 'bun:test'
import { entryKind } from '../src/files/entry-kinds.ts'
import { changeMarks, gitStateLook, isKnownGitState } from '../src/files/git-states.ts'

describe('values a newer localixd adds', () => {
  test('an entry of an unknown kind is neither a folder nor a file to open', () => {
    expect(entryKind('future-kind')).toEqual({ folder: false, opens: false })
    expect(entryKind('dir').folder).toBe(true)
  })

  test('an unknown git state is a change with a neutral mark', () => {
    expect(isKnownGitState('future-state')).toBe(false)
    expect(gitStateLook('future-state')).toMatchObject({ letter: '?', changed: true })
    expect(gitStateLook('modified').letter).toBe('M')
  })

  test('a file in an unknown state still marks its folders as changed', () => {
    const marks = changeMarks([{ path: 'src/a.ts', index: 'unmodified', worktree: 'future-state' }])
    expect(marks.files.get('src/a.ts')).toBe('future-state')
    expect(marks.folders.has('src')).toBe(true)
  })
})
