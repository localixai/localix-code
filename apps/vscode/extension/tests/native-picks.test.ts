/**
 * The native pickers' rows and the page menu's arguments: a select's values grouped under their
 * groups' names with the current one marked, a boolean's On and Off, the other options with their
 * current values (mode and model left out), harnesses ready first, and `data-vscode-context`
 * parsed for a file link, a message and a code block.
 */
import { describe, expect, test } from 'bun:test'

import type { HarnessView, OptionView, SessionView } from '@localix-code/contracts'
import { harnessId, sessionId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { fileTarget, textTarget } from '../src/commands/webview-context.ts'
import { optionTarget } from '../src/pick/option-target.ts'
import {
  currentName,
  folderRows,
  harnessRows,
  optionPlaceholder,
  optionRows,
  otherOptionRows,
} from '../src/pick/pick-rows.ts'

const model: OptionView = {
  kind: 'select',
  id: 'model',
  name: 'Model',
  category: 'model',
  value: 'sonnet',
  choices: {
    groups: [
      {
        id: 'claude',
        name: 'Claude Code',
        values: [
          { value: 'opus', name: 'Opus', description: 'Most capable', provider: null },
          { value: 'sonnet', name: 'Sonnet', description: null, provider: null },
        ],
      },
      {
        id: 'codex',
        name: 'Codex',
        values: [{ value: 'gpt', name: 'GPT', description: null, provider: null }],
      },
    ],
  },
}
const effort: OptionView = {
  kind: 'select',
  id: 'effort',
  name: 'Effort',
  category: 'thought_level',
  value: 'high',
  choices: {
    groups: [
      {
        id: null,
        name: null,
        values: [{ value: 'high', name: 'High', description: null, provider: null }],
      },
    ],
  },
}
const fast: OptionView = {
  kind: 'boolean',
  id: 'fast',
  name: 'Fast mode',
  category: null,
  value: true,
}

/** A model of a harness that says its provider. */
const served = (value: string, provider: string, own: string) => ({
  value,
  name: `${provider} · ${own}`,
  description: null,
  provider: { name: provider, model: own },
})

describe('optionRows', () => {
  test('groups get headers, the current value is marked with its description kept', () => {
    expect(
      optionRows(model).map((row) => [row.separator, row.label, row.description, row.current]),
    ).toEqual([
      [true, 'Claude Code', '', false],
      [false, 'Opus', 'Most capable', false],
      [false, 'Sonnet', 'current', true],
      [true, 'Codex', '', false],
      [false, 'GPT', '', false],
    ])
    expect(optionPlaceholder(model, 'Fix login')).toBe('Model for Fix login')
  })

  test('a harness that groups by provider gets a header per provider, rows its own names', () => {
    const grouped: OptionView = {
      ...model,
      value: 'llx/openai/sol',
      choices: {
        groups: [
          {
            id: 'llx',
            name: 'Localix CLI',
            values: [
              served('llx/openai/sol', 'OpenAI', 'Sol'),
              served('llx/openai/terra', 'OpenAI', 'Terra'),
              served('llx/google/neon', 'Google', 'Neon'),
            ],
          },
          {
            id: 'codex',
            name: 'Codex',
            values: [{ value: 'gpt', name: 'GPT', description: null, provider: null }],
          },
        ],
      },
    }
    expect(optionRows(grouped).map((row) => [row.separator, row.label])).toEqual([
      [true, 'Localix CLI · OpenAI'],
      [false, 'Sol'],
      [false, 'Terra'],
      [true, 'Localix CLI · Google'],
      [false, 'Neon'],
      [true, 'Codex'],
      [false, 'GPT'],
    ])
  })

  test('one unnamed group has no header; a boolean is On and Off', () => {
    expect(optionRows(effort).map((row) => row.separator)).toEqual([false])
    expect(optionRows(fast).map((row) => [row.label, row.value, row.current])).toEqual([
      ['On', true, true],
      ['Off', false, false],
    ])
  })

  test('the other options read with their current values; model and mode are left out', () => {
    expect(currentName(model)).toBe('Sonnet')
    expect(otherOptionRows([model, effort, fast]).map((row) => [row.label, row.value])).toEqual([
      ['Effort: High', 'effort'],
      ['Fast mode: On', 'fast'],
    ])
  })
})

const id = (raw: string) => {
  const made = harnessId(raw)
  if (made === null) throw new Error('harness id')
  return made
}

describe('harness and folder rows', () => {
  test('ready harnesses first and pickable; the others show their state', () => {
    const harnesses: HarnessView[] = [
      {
        id: id('codex'),
        name: 'Codex',
        state: 'missing',
        icon: null,
        source: null,
        removable: false,
        signIn: [],
      },
      {
        id: id('claude'),
        name: 'Claude Code',
        state: 'ready',
        icon: '<svg/>',
        source: null,
        removable: false,
        signIn: [],
      },
    ]
    expect(harnessRows(harnesses).map((row) => [row.label, row.value, row.description])).toEqual([
      ['Claude Code', 'claude', ''],
      ['Codex', null, 'missing'],
    ])
    expect(folderRows([{ name: 'shop', path: '/w/shop' }])[0]).toMatchObject({
      label: 'shop',
      description: '/w/shop',
      value: '/w/shop',
    })
  })
})

describe('webview context arguments', () => {
  test('a file link with lines, a folder, and nonsense', () => {
    expect(
      fileTarget({ webviewSection: 'file', path: '/w/a.ts', line: 12, endLine: 14, folder: false }),
    ).toEqual({ path: '/w/a.ts', lines: { start: 12, end: 14 }, folder: false })
    expect(fileTarget({ path: '/w/src', folder: true })).toEqual({
      path: '/w/src',
      lines: null,
      folder: true,
    })
    expect(fileTarget({ path: '/w/a.ts', line: 9, endLine: 3 })?.lines).toEqual({
      start: 9,
      end: 9,
    })
    expect(fileTarget({ path: '' })).toBeNull()
    expect(fileTarget('x')).toBeNull()
  })

  test('a message and a code block', () => {
    expect(textTarget({ webviewSection: 'message', text: 'hi' })).toEqual({
      text: 'hi',
      language: null,
    })
    expect(textTarget({ text: 'ls', language: 'sh' })).toEqual({ text: 'ls', language: 'sh' })
    expect(textTarget({ language: 'sh' })).toBeNull()
  })
})

describe('optionTarget', () => {
  test('no session: the new chat draft, answered as draft.option', () => {
    const state = {
      ...EMPTY_STATE,
      draft: { harness: null, options: [model, fast], commands: [], loading: false },
    }
    const target = optionTarget(state, null)
    expect(target?.options).toEqual([model, fast])
    expect(target?.subject).toBe('the new chat')
    expect(target?.intent('model', 'opus')).toEqual({
      type: 'draft.option',
      option: 'model',
      value: 'opus',
    })
    expect(target === null ? '' : optionPlaceholder(model, target.subject)).toBe(
      'Model for the new chat',
    )
  })

  test('a session: its options, answered as option for it; one not open is null', () => {
    const s1 = sessionId('s1')
    if (s1 === null) throw new Error('session s1')
    const session = { id: s1, title: 'Fix login', options: [effort] } as unknown as SessionView
    const state = { ...EMPTY_STATE, open: { [s1]: session } }
    expect(optionTarget(state, s1)?.intent('effort', 'high')).toEqual({
      type: 'option',
      session: s1,
      option: 'effort',
      value: 'high',
    })
    const other = sessionId('s2')
    expect(other === null ? null : optionTarget(state, other)).toBeNull()
  })

  test('the first row of each harness group stands for that harness', () => {
    expect(
      optionRows(model).flatMap((row) => (row.harness === undefined ? [] : [row.label])),
    ).toEqual(['Opus', 'GPT'])
  })
})
