//! A prompt's refs go as the ACP blocks the agent reads, and come back as the same parts.
import { expect, test } from 'bun:test'
import { blocksOf, editorRef, refFace, refKey, refOf, type FileRef, type FolderRef, type ImageRef, type Ref }
  from './prompt-blocks'
import type { ContextRef } from './sources'
import { sure } from '../test-page'

const file: FileRef = { kind: 'file', path: '/p/src/app.jsx', lines: null }
const lines: FileRef = { kind: 'file', path: '/p/src/app.jsx', lines: { start: 3, end: 9 }, text: null }
const selection: FileRef = { kind: 'file', path: '/p/src/app.jsx', lines: { start: 3, end: 9 }, text: 'const a = 1' }
const folder: FolderRef = { kind: 'folder', path: '/p/src' }
const image: ImageRef = { kind: 'image', name: 'shot.png', mime: 'image/png', data: 'iVBOR' }
/** The selected text a ref read back carries, when it is a file's. */
const textIn = (ref: Ref | null) => ref?.kind === 'file' ? ref.text : undefined

test('a file is a link, its lines in the name and the fragment; a folder a link with a slash', () => {
  expect(blocksOf('Look', [file, lines, folder])).toEqual([
    { type: 'text', text: 'Look' },
    { type: 'resource_link', name: 'app.jsx', uri: 'file:///p/src/app.jsx' },
    { type: 'resource_link', name: 'app.jsx:3-9', uri: 'file:///p/src/app.jsx#L3-L9' },
    { type: 'resource_link', name: 'src/', uri: 'file:///p/src/' },
  ])
})

test('a selection goes with its text, a picture inline, and words only when there are any', () => {
  expect(blocksOf('  ', [selection, image])).toEqual([
    { type: 'resource', resource: { uri: 'file:///p/src/app.jsx#L3-L9', text: 'const a = 1' } },
    { type: 'image', data: 'iVBOR', mimeType: 'image/png' },
  ])
})

test('the same ref twice is sent once', () => {
  expect(blocksOf('x', [file, { ...file }, folder, { ...folder }])).toHaveLength(3)
  expect(refKey(lines)).toBe('file:/p/src/app.jsx:3-9')
})

test('the blocks read back into the parts they were made from', () => {
  for (const ref of [file, lines, selection, folder]) {
    const [block] = blocksOf('', [ref])
    expect(refKey(sure(refOf(block), 'the ref read back'))).toBe(refKey(ref))
  }
  expect(textIn(refOf(blocksOf('', [selection])[0]))).toBe('const a = 1')
  expect(refOf({ type: 'text', text: 'hi' })).toBeNull()
  expect(refOf({ type: 'resource_link', uri: 'https://x.dev', name: 'x' })).toBeNull()
})

test('the editor gives its file, or its selection with the text, and a chip reads its name and lines', () => {
  expect(editorRef({ path: '/p/a.rs', name: 'a.rs', lines: null, cols: null, text: null }))
    .toEqual({ kind: 'file', path: '/p/a.rs', lines: null, text: null })
  expect(editorRef({ path: '/p/a.rs', lines: { start: 12, end: 20 }, cols: { start: 1, end: 4 }, text: 'x' }))
    .toEqual({ kind: 'file', path: '/p/a.rs', lines: { start: 12, end: 20 }, text: 'x' })
  expect(editorRef(null)).toBeNull()
  expect(refFace(lines)).toEqual({ name: 'app.jsx', rest: ':3-9' })
  expect(refFace(folder)).toEqual({ name: 'src', rest: '/' })
  expect(refFace(image)).toEqual({ name: 'shot.png', rest: '' })
})

test('a source goes with the text gathered as the message went, and reads back into its chip', () => {
  const changes: ContextRef = { kind: 'context', source: 'changes', label: 'Changes', detail: 'app', ref: null }
  const commit: ContextRef = { kind: 'context', source: 'commit', label: '0123abc', detail: 'Fix it', ref: '0123abcdef' }
  const gathered = new Map([[refKey(changes), 'diff --git a b'], [refKey(commit), 'commit 0123abcdef']])
  const blocks = blocksOf('Review these changes.', [changes, commit, { ...changes }], gathered)
  expect(blocks).toEqual([
    { type: 'text', text: 'Review these changes.' },
    { type: 'resource', resource: { uri: 'localix-context://changes/app', mimeType: 'text/x-diff', text: 'diff --git a b' } },
    { type: 'resource', resource: { uri: 'localix-context://commit/0123abcdef?detail=Fix%20it', mimeType: 'text/x-diff',
      text: 'commit 0123abcdef' } },
  ])
  expect(refOf(blocks[1])).toEqual(changes)
  expect(refOf(blocks[2])).toEqual({ ...commit, label: '0123abc' })
  expect(refFace(changes)).toEqual({ name: 'Changes', rest: ' app' })
  expect(refKey(commit)).toBe('context:commit:0123abcdef')
})
