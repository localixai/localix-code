/**
 * A file's draft follows the desktop editor's rules (`apps/desktop/src/editor/page.ts`): the
 * text is the person's until they save it; a text they did not touch follows the disk; one they
 * did stays theirs, and the disk's change is told with Reload and Keep Mine; a file gone keeps
 * its text, to be saved again; a save is sent once, against the disk's hash it was based on.
 */
import { describe, expect, test } from 'bun:test'

import * as fc from 'fast-check'

import {
  diskChanged,
  diskGone,
  dirty,
  edited,
  keep,
  opened,
  refused,
  reload,
  saved,
  saving,
  spliceOf,
} from '../src/draft.ts'

const start = opened('one\n', 'h1')

/** A save that must start: the test fails here, by name, when it does not. */
function sending(draft: Parameters<typeof saving>[0]) {
  const sent = saving(draft)
  if (sent === null) throw new Error('expected a save to start')
  return sent
}

describe('a draft', () => {
  test('opens clean as the disk holds it', () => {
    expect(start.text).toBe('one\n')
    expect(dirty(start)).toBe(false)
    expect(start.notice).toBeNull()
  })

  test('is dirty while its text differs from the disk, clean again when it matches', () => {
    expect(dirty(edited(start, 'two\n'))).toBe(true)
    expect(dirty(edited(edited(start, 'two\n'), 'one\n'))).toBe(false)
  })

  test('saves once, against the hash it was based on, and takes what was sent as the disk', () => {
    const typed = edited(start, 'two\n')
    const sent = sending(typed)
    expect(sent.send).toEqual({ text: 'two\n', base: 'h1' })
    expect(saving(sent.draft)).toBeNull()
    expect(saving(start)).toBeNull()
    const kept = saved(sent.draft, 'h2')
    expect(dirty(kept)).toBe(false)
    expect(kept.hash).toBe('h2')
  })

  test('keeps typing made while a save was out: still dirty after the answer', () => {
    const sent = sending(edited(start, 'two\n'))
    const kept = saved(edited(sent.draft, 'three\n'), 'h2')
    expect(kept.disk).toBe('two\n')
    expect(dirty(kept)).toBe(true)
  })

  test('says why a save failed, with Try Again', () => {
    const sent = sending(edited(start, 'two\n'))
    const failed = refused(sent.draft, { why: 'no space left' })
    expect(failed.notice?.words).toBe('Could not save: no space left.')
    expect(failed.notice?.actions).toEqual(['retry'])
    expect(saving(failed)).not.toBeNull()
  })

  test('a clean text follows the disk without asking', () => {
    const moved = diskChanged(start, 'new\n', 'h2')
    expect(moved.text).toBe('new\n')
    expect(moved.notice).toBeNull()
  })

  test('a typed text stays the person’s and is asked about: Reload takes the disk, Keep Mine keeps it', () => {
    const moved = diskChanged(edited(start, 'mine\n'), 'theirs\n', 'h2')
    expect(moved.text).toBe('mine\n')
    expect(moved.notice?.words).toBe('This file changed on disk.')
    expect(moved.notice?.actions).toEqual(['reload', 'keep'])
    expect(reload(moved).text).toBe('theirs\n')
    expect(dirty(reload(moved))).toBe(false)
    const mine = keep(moved)
    expect(mine.notice).toBeNull()
    expect(saving(mine)?.send).toEqual({ text: 'mine\n', base: 'h2' })
  })

  test('a disk that comes to the typed text clears the question', () => {
    const moved = diskChanged(edited(start, 'same\n'), 'same\n', 'h2')
    expect(moved.notice).toBeNull()
    expect(dirty(moved)).toBe(false)
  })

  test('a save refused as the disk moved asks as a change on disk does', () => {
    const sent = sending(edited(start, 'two\n'))
    const asked = refused(sent.draft, { conflict: true })
    expect(asked.notice?.actions).toEqual(['reload', 'keep'])
  })

  test('a file gone keeps its text and offers Save, written anew', () => {
    const gone = diskGone(edited(start, 'two\n'))
    expect(gone.text).toBe('two\n')
    expect(dirty(gone)).toBe(true)
    expect(gone.notice?.words).toBe('This file was deleted or moved.')
    expect(gone.notice?.actions).toEqual(['save'])
    expect(saving(gone)?.send).toEqual({ text: 'two\n', base: null })
  })
})

describe('the splice from one text to another', () => {
  test('applied to the old text gives the new one, and touches only what differs', () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (was, now) => {
        const { from, to, insert } = spliceOf(was, now)
        expect(was.slice(0, from) + insert + was.slice(to)).toBe(now)
        expect(to - from).toBeLessThanOrEqual(was.length)
      }),
    )
  })

  test('is empty between equal texts', () => {
    expect(spliceOf('abc', 'abc')).toEqual({ from: 3, to: 3, insert: '' })
  })
})
