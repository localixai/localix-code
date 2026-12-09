/**
 * How chips and pickers read: a label per ref kind, glyphs by extension, the implicit editor's
 * ref, short tags, and that no chip is ever empty.
 */
import { expect, test } from 'bun:test'

import type { OptionView } from '@localix-code/contracts'

import { toolbarPlan } from '../src/composer/picker-face.ts'
import { fileGlyph, implicitRef, refFace } from '../src/composer/ref-face.ts'
import { compactValue } from '../src/composer/toolbar-fit.ts'

test('each ref kind reads as a short label with a dimmed suffix and opens what it can', () => {
  const sel = refFace({ kind: 'selection', path: '/w/src/a.ts', lines: { start: 3, end: 9 } })
  expect([sel.label, sel.suffix, sel.open?.path]).toEqual(['a.ts', ':3-9', '/w/src/a.ts'])
  const one = refFace({ kind: 'file', path: '/w/a.ts', lines: { start: 4, end: 4 } })
  expect(one.suffix).toBe(':4')
  const symbol = refFace({
    kind: 'symbol',
    path: '/w/q.ts',
    lines: { start: 1, end: 2 },
    name: 'Queue',
    symbol: 'class',
  })
  expect([symbol.label, symbol.glyph]).toEqual(['Queue', 'sym-class'])
  expect(refFace({ kind: 'problems', path: null })).toMatchObject({ label: 'Problems', open: null })
  expect(refFace({ kind: 'changes', folder: '/w/shop', scope: 'staged' })).toMatchObject({
    label: 'Staged changes',
    suffix: 'shop',
  })
  expect(refFace({ kind: 'terminal', terminal: 'zsh' }).label).toBe('zsh')
  expect(refFace({ kind: 'folder', path: '/w/docs/' }).label).toBe('docs')
})

test('a file glyph follows its extension', () => {
  expect(fileGlyph('/w/a.tsx')).toBe('file-code')
  expect(fileGlyph('/w/README.md')).toBe('file-doc')
  expect(fileGlyph('/w/package.json')).toBe('file-data')
  expect(fileGlyph('/w/logo.PNG')).toBe('image')
  expect(fileGlyph('/w/Makefile')).toBe('file')
  expect(fileGlyph('/w/.env')).toBe('file')
})

test('the implicit editor offers its selection, else its file', () => {
  const editor = { path: '/w/a.ts', label: 'a.ts', language: 'ts', selection: null }
  expect(implicitRef(editor)).toEqual({ kind: 'file', path: '/w/a.ts', lines: null })
  expect(implicitRef({ ...editor, selection: { start: 1, end: 2 } })).toEqual({
    kind: 'selection',
    path: '/w/a.ts',
    lines: { start: 1, end: 2 },
  })
  expect(implicitRef(null)).toBeNull()
})

test('with no file open, what the host says the chat sits beside is the implicit context', () => {
  const editor = { path: '/w/a.ts', label: 'a.ts', language: 'ts', selection: null }
  const card = { kind: 'card', card: 'c3', label: 'Fix the login' } as const
  expect(implicitRef(null, card)).toEqual(card)
  expect(implicitRef(editor, card)).toEqual({ kind: 'file', path: '/w/a.ts', lines: null })
  expect(implicitRef(null, null)).toBeNull()
})

test('a card chip reads as its title and says it is a card of the board', () => {
  const face = refFace({ kind: 'card', card: 'c3', label: 'Fix the login' })
  expect(face.glyph).toBe('card')
  expect(face.label).toBe('Fix the login')
  expect(face.title).toBe('Card c3 of the board: Fix the login')
  expect(face.open).toBeNull()
})

test('a tag reads by its first word', () => {
  expect(compactValue('Bypass permissions')).toBe('Bypass')
  expect(compactValue('Fast mode (beta)')).toBe('Fast')
  expect(compactValue('')).toBe('')
})

const select = (value: string, names: readonly [string, string][]): OptionView => ({
  kind: 'select',
  id: 'x',
  name: 'Format',
  category: null,
  value,
  choices: {
    groups: [
      {
        id: null,
        name: null,
        values: names.map(([v, n]) => ({ value: v, name: n, description: null, provider: null })),
      },
    ],
  },
})

const none = { harnesses: [], own: null }

const modeOf = (value: string, name: string): OptionView => ({
  ...select(value, [['on', name]]),
  id: 'mode',
  category: 'mode',
})

test('no picker is an empty chip: a missing or blank value shows the option name', () => {
  expect(toolbarPlan([modeOf('', 'On')], none).mode?.name).toBe('Format')
  expect(toolbarPlan([modeOf('on', '  ')], none).mode?.name).toBe('on')
  expect(toolbarPlan([modeOf('on', 'On')], none).mode).toMatchObject({
    name: 'On',
    title: 'Format: On',
  })
})

test('the plan keeps mode and model as chips, the rest as settings, tags for what is on', () => {
  const model = { ...select('m', [['m', 'M']]), id: 'model', category: 'model' }
  const mode = { ...select('a', [['a', 'Agent']]), id: 'mode', category: 'mode' }
  const other = { ...select('o', [['o', 'O']]), id: 'other' }
  const fast: OptionView = {
    kind: 'boolean',
    id: 'f',
    name: 'Fast mode',
    category: null,
    value: true,
  }
  const off: OptionView = { kind: 'boolean', id: 'u', name: 'Ultra', category: null, value: false }
  const plan = toolbarPlan([other, fast, model, off, mode], none)
  expect([plan.mode?.option.id, plan.model?.option.id]).toEqual(['mode', 'model'])
  expect(plan.settings.map((option) => option.id)).toEqual(['other', 'f', 'u'])
  expect(plan.tags.map((tag) => tag.label)).toEqual(['Fast'])
})

const on = (id: string, name: string): OptionView => ({
  kind: 'boolean',
  id,
  name,
  category: null,
  value: true,
})

test('tags that would read the same keep their whole names', () => {
  const plan = toolbarPlan(
    [on('a', 'Fast mode'), on('b', 'Fast apply'), on('c', 'Ultracode')],
    none,
  )
  expect(plan.tags.map((tag) => tag.label)).toEqual(['Fast mode', 'Fast apply', 'Ultracode'])
})

const effortOf = (value: string): OptionView => ({
  ...select(value, [
    ['default', 'Default'],
    ['high', 'High'],
  ]),
  id: 'effort',
  category: 'thought_level',
})

test("the model chip names an effort only when one is chosen, not the harness's default", () => {
  const model = { ...select('default', [['default', 'Default']]), id: 'model', category: 'model' }
  expect(toolbarPlan([model, effortOf('default')], none).model).toMatchObject({
    short: 'Default',
    effort: null,
  })
  expect(toolbarPlan([model, effortOf('high')], none).model?.effort).toBe('High')
})
