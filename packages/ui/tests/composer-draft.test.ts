/**
 * The composer's draft as data: chips kept once, inserts folded in, Backspace taking the last
 * chip, and what a prompt sends (text, then refs with the implicit one first, then images).
 */
import { expect, test } from 'bun:test'

import type { ContextRef, DraftPart, Suggestion } from '@localix-code/contracts'

import {
  addParts,
  attachedAlready,
  draftParts,
  dropLast,
  insertParts,
  refKey,
} from '../src/composer/draft-parts.ts'
import { byGroup } from '../src/composer/use-mentions.ts'

const ref = (r: ContextRef): DraftPart => ({ kind: 'ref', ref: r })
const file: ContextRef = { kind: 'file', path: '/w/a.ts', lines: null }
const range: ContextRef = { kind: 'file', path: '/w/a.ts', lines: { start: 1, end: 4 } }
const selection: ContextRef = { kind: 'selection', path: '/w/a.ts', lines: { start: 1, end: 4 } }
const image: DraftPart = { kind: 'image', mime: 'image/png', data: 'AAAA', name: 'shot.png' }

test('chips are kept once, in the order first seen; text never becomes a chip', () => {
  const parts = addParts([ref(file)], [ref(file), ref(range), { kind: 'text', text: 'x' }])
  expect(parts).toEqual([ref(file), ref(range)])
  expect(addParts(parts, [ref(file)])).toBe(parts)
  expect(addParts(parts, [ref(selection)])).toBe(parts)
})

test('a selection and a file range over the same lines are one ref', () => {
  expect(refKey(selection)).toBe(refKey(range))
  expect(refKey(file)).not.toBe(refKey(range))
})

test('an insert joins text on its own line and adds the rest as chips', () => {
  const draft = insertParts({ text: 'look  ', parts: [] }, [
    { kind: 'text', text: 'here' },
    ref(file),
  ])
  expect(draft).toEqual({ text: 'look\nhere', parts: [ref(file)] })
  expect(insertParts({ text: '', parts: [] }, [image]).text).toBe('')
})

test('Backspace at the start takes the last chip, and nothing when there is none', () => {
  const draft = { text: 'x', parts: [ref(file), image] }
  expect(dropLast(draft)).toEqual({ text: 'x', parts: [ref(file)] })
  const empty = { text: 'x', parts: [] }
  expect(dropLast(empty)).toBe(empty)
})

test('a prompt sends text first, then refs (implicit first), then images', () => {
  const draft = { text: '  why?  ', parts: [image, ref(file)] }
  expect(draftParts(draft, selection)).toEqual([
    { kind: 'text', text: 'why?' },
    ref(selection),
    ref(file),
    image,
  ])
  expect(draftParts(draft, null)).toEqual([{ kind: 'text', text: 'why?' }, ref(file), image])
})

test('the implicit ref is sent once when it is attached already, and never alone', () => {
  expect(draftParts({ text: 'a', parts: [ref(range)] }, selection)).toEqual([
    { kind: 'text', text: 'a' },
    ref(selection),
  ])
  expect(draftParts({ text: '   ', parts: [] }, selection)).toEqual([])
})

const row = (path: string, group: Suggestion['group']): Suggestion => ({
  ref: { kind: 'file', path, lines: null },
  scope: null,
  label: path,
  detail: '',
  group,
  icon: 'file',
})

const shown = (rows: readonly Suggestion[]) => byGroup(rows).map((r) => `${r.group}:${r.label}`)

test('the @ rows keep the host order of groups, each group together, each ref once', () => {
  expect(shown([row('/b', 'files'), row('/a', 'editors'), row('/a', 'files')])).toEqual([
    'files:/b',
    'editors:/a',
  ])
  expect(
    shown([row('/a', 'editors'), row('/c', 'context'), row('/r', 'files'), row('/b', 'editors')]),
  ).toEqual(['editors:/a', 'editors:/b', 'context:/c', 'files:/r'])
})

test('the editor chip steps aside when the same lines are attached already', () => {
  const lines = { start: 14, end: 22 }
  const editor: ContextRef = { kind: 'selection', path: '/shop/src/cart.ts', lines }
  const same: DraftPart = {
    kind: 'ref',
    ref: { kind: 'selection', path: '/shop/src/cart.ts', lines },
  }
  const other: DraftPart = {
    kind: 'ref',
    ref: { kind: 'selection', path: '/shop/src/cart.ts', lines: { start: 1, end: 3 } },
  }
  expect(attachedAlready(editor, [same])).toBe(true)
  expect(attachedAlready(editor, [other])).toBe(false)
  expect(attachedAlready(editor, [{ kind: 'text', text: 'x' }])).toBe(false)
  expect(attachedAlready(null, [same])).toBe(false)
})
