/**
 * The model picker's logic: short names beside a harness's mark, which option reads as the
 * effort, the catalog's tabs and providers, the list per tab and a search across harnesses, the
 * favourites in the order starred, and the rail and list keys.
 */
import { expect, test } from 'bun:test'

import type { HarnessView, OptionView } from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'

import {
  catalogOf,
  effortOption,
  shortModelName,
  splitProvider,
} from '../src/composer/model/model-catalog.ts'
import { FAVOURITES, rowsFor } from '../src/composer/model/model-rows.ts'
import type { PickerFocus } from '../src/composer/model/picker-keys.ts'
import { keyName, pickerKey } from '../src/composer/model/picker-keys.ts'

test('a short name drops the provider and a first word that repeats the harness', () => {
  expect(shortModelName('Claude Sonnet 5.5', 'Claude Code')).toBe('Sonnet 5.5')
  expect(shortModelName('Google/Gemini 3.8 Flash', 'OpenCode')).toBe('Gemini 3.8 Flash')
  expect(shortModelName('6.2 Sol', 'Codex')).toBe('6.2 Sol')
  // Only a version would be left: the name stays whole.
  expect(shortModelName('Gemini 3.1 Pro', 'Gemini CLI')).toBe('Gemini 3.1 Pro')
  expect(shortModelName('claude opus', 'Claude Code')).toBe('opus')
  expect(shortModelName('Default (recommended)', 'Claude Agent')).toBe('Default')
  expect(shortModelName('(beta)', 'Codex')).toBe('(beta)')
  expect(splitProvider('Google/Gemini 3.8 Flash')).toEqual({
    provider: 'Google',
    rest: 'Gemini 3.8 Flash',
  })
  expect(splitProvider('OpenCode Zen/Big Pickle').provider).toBe('OpenCode Zen')
  expect(splitProvider('Sonnet (1M) / beta')).toEqual({
    provider: null,
    rest: 'Sonnet (1M) / beta',
  })
})

const select = (id: string, category: string | null, values: readonly string[]): OptionView => ({
  kind: 'select',
  id,
  name: id,
  category,
  value: values[0] ?? '',
  choices: {
    groups: [
      {
        id: null,
        name: null,
        values: values.map((v) => ({ value: v, name: v, description: null, provider: null })),
      },
    ],
  },
})

test('the effort is the thought level, else a select whose id says effort', () => {
  const level = select('depth', 'thought_level', ['low'])
  const reasoning = select('reasoning_effort', null, ['high'])
  const agent = select('agent', null, ['default'])
  expect(effortOption([agent, level, reasoning])?.id).toBe('depth')
  expect(effortOption([agent, reasoning])?.id).toBe('reasoning_effort')
  expect(effortOption([select('effort', null, ['max'])])?.id).toBe('effort')
  const toggle: OptionView = {
    kind: 'boolean',
    id: 'effort',
    name: 'E',
    category: null,
    value: true,
  }
  expect(effortOption([agent, toggle])).toBeNull()
})

const must = <T>(value: T | null): T => {
  if (value === null) throw new Error('missing')
  return value
}

const HARNESSES: HarnessView[] = [
  {
    id: must(harnessId('claude')),
    name: 'Claude Code',
    state: 'ready',
    icon: null,
    source: null,
    removable: false,
    signIn: [],
  },
  {
    id: must(harnessId('codex')),
    name: 'Codex',
    state: 'missing',
    icon: null,
    source: null,
    removable: false,
    signIn: [],
  },
  {
    id: must(harnessId('opencode')),
    name: 'OpenCode',
    state: 'ready',
    icon: null,
    source: null,
    removable: false,
    signIn: [],
  },
]

const value = (v: string, name: string) => ({ value: v, name, description: null, provider: null })

const MODEL: OptionView = {
  kind: 'select',
  id: 'model',
  name: 'Model',
  category: 'model',
  value: 'claude/sonnet',
  choices: {
    groups: [
      {
        id: 'claude',
        name: 'Claude Code',
        values: [
          value('claude/opus', 'Claude Opus 5.5'),
          value('claude/sonnet', 'Claude Sonnet 5.5'),
        ],
      },
      { id: 'codex', name: 'Codex', values: [value('codex/sol', '6.2 Sol')] },
      {
        id: 'opencode',
        name: 'OpenCode',
        values: [
          value('opencode/google/flash', 'Google/Gemini 3.8 Flash'),
          value('opencode/anthropic/sonnet', 'Anthropic/Claude Sonnet 5.5'),
          value('opencode/google/pro', 'Google/Gemini 3.1 Pro'),
        ],
      },
    ],
  },
}

const catalog = catalogOf(MODEL, HARNESSES, null)

test('the catalog has a tab per harness, greyed when it cannot run, and finds the current model', () => {
  expect(catalog.tabs.map((tab) => [tab.id, tab.available])).toEqual([
    ['claude', true],
    ['codex', false],
    ['opencode', true],
  ])
  expect(catalog.tabs[1]?.hint).toBe('Codex is not installed')
  expect(catalog.current).toMatchObject({ value: 'claude/sonnet', short: 'Sonnet 5.5' })
  const own = catalogOf(select('model', 'model', ['a']), HARNESSES, {
    id: must(harnessId('claude')),
    name: 'Claude Code',
  })
  expect(own.tabs.map((tab) => tab.name)).toEqual(['Claude Code'])
})

const names = (rows: ReturnType<typeof rowsFor>) =>
  rows.groups.map((group) => [group.name, group.rows.map((row) => row.entry.name)])

test('a harness tab groups its models by provider; Favourites keeps the order starred', () => {
  expect(names(rowsFor(catalog, 'opencode', '', []))).toEqual([
    ['Google', ['Gemini 3.8 Flash', 'Gemini 3.1 Pro']],
    ['Anthropic', ['Claude Sonnet 5.5']],
  ])
  const starred = rowsFor(catalog, FAVOURITES, '', ['codex/sol', 'claude/opus', 'gone'])
  expect(starred.models.map((entry) => entry.value)).toEqual(['codex/sol', 'claude/opus'])
  expect(starred.groups[0]?.rows.map((row) => row.suffix)).toEqual(['Codex', 'Claude Code'])
})

test('a search spans every harness, names that start with it first, each with its origin', () => {
  const found = rowsFor(catalog, 'codex', 'sonnet', [])
  expect(found.models.map((entry) => entry.value)).toEqual([
    'claude/sonnet',
    'opencode/anthropic/sonnet',
  ])
  expect(found.groups[0]?.rows.map((row) => row.suffix)).toEqual([
    'Claude Code',
    'OpenCode · Anthropic',
  ])
  expect(rowsFor(catalog, 'claude', 'gemini pro', []).models.map((e) => e.value)).toEqual([
    'opencode/google/pro',
  ])
  expect(rowsFor(catalog, 'claude', 'nothing', []).models).toEqual([])
})

const at = (zone: PickerFocus['zone'], tab: number, row: number): PickerFocus => ({
  zone,
  tab,
  row,
})
const room = { tabs: 4, rows: 3, caretAtStart: true, beyond: true }

test('in the list the arrows move and clamp, Enter picks, ← at the start goes to the rail', () => {
  expect(pickerKey(at('list', 1, 0), 'down', room)).toEqual({ focus: at('list', 1, 1), act: null })
  expect(pickerKey(at('list', 1, 2), 'down', room)?.focus.row).toBe(2)
  expect(pickerKey(at('list', 1, 0), 'up', room)?.focus.row).toBe(0)
  expect(pickerKey(at('list', 1, 2), 'enter', room)?.act).toBe('pick')
  expect(pickerKey(at('list', 1, 2), 'enter', { ...room, rows: 0 })?.act).toBeNull()
  expect(pickerKey(at('list', 1, 0), 'left', room)?.focus.zone).toBe('rail')
  // Inside the typed text ← and → are the field's.
  expect(pickerKey(at('list', 1, 0), 'left', { ...room, caretAtStart: false })).toBeNull()
  expect(pickerKey(at('list', 1, 0), 'right', room)).toBeNull()
  expect(pickerKey(at('list', 1, 0), 'tab', room)?.focus.zone).toBe('rail')
  expect(pickerKey(at('list', 1, 0), 'back', room)).toBeNull()
  expect(pickerKey(at('list', 1, 0), 'escape', room)?.act).toBe('close')
})

test('on the rail the arrows change the tab, → Enter or Shift-Tab go back, Tab goes on', () => {
  expect(pickerKey(at('rail', 1, 2), 'down', room)).toEqual({ focus: at('rail', 2, 0), act: 'tab' })
  expect(pickerKey(at('rail', 0, 2), 'up', room)).toEqual({ focus: at('rail', 0, 2), act: null })
  expect(pickerKey(at('rail', 3, 0), 'down', room)?.act).toBeNull()
  expect(pickerKey(at('rail', 2, 0), 'right', room)?.focus.zone).toBe('list')
  expect(pickerKey(at('rail', 2, 0), 'tab', room)).toBeNull()
  expect(pickerKey(at('rail', 2, 0), 'back', room)?.focus.zone).toBe('list')
  expect(pickerKey(at('rail', 2, 0), 'enter', room)).toEqual({ focus: at('list', 2, 0), act: null })
  expect(pickerKey(at('rail', 2, 0), 'escape', room)?.act).toBe('close')
})

test('with nothing past the field to step to, Tab and Shift-Tab go round the list and the agents', () => {
  const alone = { ...room, beyond: false }
  expect(pickerKey(at('list', 1, 2), 'tab', alone)?.focus).toEqual(at('rail', 1, 2))
  expect(pickerKey(at('rail', 1, 2), 'tab', alone)?.focus).toEqual(at('list', 1, 2))
  expect(pickerKey(at('list', 1, 2), 'back', alone)?.focus).toEqual(at('rail', 1, 2))
  expect(pickerKey(at('rail', 1, 2), 'back', alone)?.focus).toEqual(at('list', 1, 2))
})

test('Tab and Shift-Tab are two keys of the picker', () => {
  const tab = { key: 'Tab', altKey: false, metaKey: false, ctrlKey: false, isComposing: false }
  expect(keyName({ ...tab, shiftKey: false })).toBe('tab')
  expect(keyName({ ...tab, shiftKey: true })).toBe('back')
})

test('a provider the harness says is the entry’s, and its model’s own name the row’s', () => {
  const said: OptionView = {
    ...MODEL,
    value: 'claude/x',
    choices: {
      groups: [
        {
          id: 'claude',
          name: 'Claude Code',
          values: [
            {
              value: 'claude/openai/sol',
              name: 'OpenAI · GPT-6.2 Sol',
              description: null,
              provider: { name: 'OpenAI', model: 'GPT-6.2 Sol' },
            },
          ],
        },
      ],
    },
  }
  const entry = catalogOf(said, HARNESSES, null).entries[0]
  expect(entry).toMatchObject({ provider: 'OpenAI', name: 'GPT-6.2 Sol', short: 'GPT-6.2 Sol' })
})
