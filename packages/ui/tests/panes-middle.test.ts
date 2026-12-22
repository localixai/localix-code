/**
 * What stands in the window's middle as documents are open (`workspace/pane-stacks.tsx`): they take
 * it, but on a phone, whose documents rise in a sheet: with no project open the choice of one stays
 * behind the sheet, never an empty screen once it is shut.
 */
import { expect, test } from 'bun:test'

import type { WorkDocs } from '../src/workspace/docs.ts'
import { NO_DOCS, opened } from '../src/workspace/docs.ts'
import { takesMiddle } from '../src/workspace/pane-stacks.tsx'

const page: WorkDocs = opened(NO_DOCS, { kind: 'page', id: 'p', url: 'https://acme.dev/' })

test('documents take the middle of a window, with a project or none', () => {
  expect(takesMiddle({ docs: page }, true, false)).toBe(true)
  expect(takesMiddle({ docs: page }, false, false)).toBe(true)
  expect(takesMiddle({ docs: NO_DOCS }, false, false)).toBe(false)
})

test('on a phone with no project a page leaves the choice of one behind its sheet', () => {
  expect(takesMiddle({ docs: page }, false, true)).toBe(false)
  expect(takesMiddle({ docs: page }, true, true)).toBe(true)
})
