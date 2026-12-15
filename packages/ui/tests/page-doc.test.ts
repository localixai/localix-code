/**
 * A web page as a document of a work session (TERM-136, docs/windows.md): its key, its tab's
 * name, and its address kept across a reload, so the page comes back where it was.
 */
import { describe, expect, test } from 'bun:test'

import { docKey, pathOf, readDoc } from '../src/workspace/docs.ts'
import { labelOf } from '../src/workspace/doc-tab.tsx'

const page = { kind: 'page', id: 'p1', url: 'http://localhost:5173/login' } as const

describe('a page as a document', () => {
  test('has a key of its own and no file', () => {
    expect(docKey(page)).toBe('p:p1')
    expect(pathOf(page)).toBeNull()
  })

  test("is named by its address's host while it has no title", () => {
    expect(labelOf(page, new Map())).toBe('localhost:5173')
  })

  test('reads back with its address, and not without one or with a scheme it never loads', () => {
    expect(readDoc(page)).toEqual(page)
    expect(readDoc({ kind: 'page', id: 'p1' })).toBeNull()
    expect(readDoc({ kind: 'page', id: 'p1', url: 'file:///etc/passwd' })).toBeNull()
    expect(readDoc({ kind: 'page', id: 'p1', url: 'javascript:alert(1)' })).toBeNull()
  })
})
