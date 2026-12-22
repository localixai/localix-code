/**
 * The bridge's parsers: every intent and host message the other side may send is taken, and
 * what is not one of them is refused (LS-TS-3).
 */
import { describe, expect, test } from 'bun:test'

import { decodeHostMessage, decodeIntent } from '../src/index.ts'

describe('decodeIntent', () => {
  test('takes a prompt with its parts', () => {
    const intent = {
      type: 'prompt',
      session: 's1',
      key: 'k1',
      parts: [
        { kind: 'text', text: 'hi' },
        { kind: 'ref', ref: { kind: 'file', path: '/a.ts', lines: { start: 3, end: 9 } } },
        { kind: 'ref', ref: { kind: 'problems', path: null } },
      ],
    } as const
    expect(decodeIntent(intent) as unknown).toEqual(intent)
  })

  test('takes nullable fields as null', () => {
    expect(decodeIntent({ type: 'session.new', harness: null, cwd: null })).toEqual({
      type: 'session.new',
      harness: null,
      cwd: null,
      prompt: null,
      model: null,
    })
  })

  test('drops fields an intent does not have', () => {
    expect(decodeIntent({ type: 'attach', extra: 1 })).toEqual({ type: 'attach' })
  })

  test('refuses an empty id, an unknown type, a prototype key and a non-object', () => {
    expect(decodeIntent({ type: 'cancel', session: '' })).toBeNull()
    expect(decodeIntent({ type: 'nope' })).toBeNull()
    expect(decodeIntent({ type: 'toString' })).toBeNull()
    expect(decodeIntent('ready')).toBeNull()
    expect(decodeIntent(null)).toBeNull()
  })

  test('takes a form answer whose value is a list of strings', () => {
    const intent = decodeIntent({
      type: 'answer',
      session: 's',
      ask: '1',
      answer: { kind: 'form', values: { q1: ['B', 'C'], q0: 'A' } },
    })
    expect(intent).toMatchObject({ answer: { values: { q1: ['B', 'C'], q0: 'A' } } })
    expect(
      decodeIntent({
        type: 'answer',
        session: 's',
        ask: '1',
        answer: { kind: 'form', values: { q1: [1] } },
      }),
    ).toBeNull()
  })

  test('takes a dropped file as its name and bytes', () => {
    expect(decodeIntent({ type: 'attach.file', name: 'a.pdf', data: 'JVBERi0=' })).toEqual({
      type: 'attach.file',
      name: 'a.pdf',
      data: 'JVBERi0=',
    })
    expect(decodeIntent({ type: 'attach.file', name: 'a.pdf' })).toBeNull()
  })

  test('takes what a chip asks to show: a ref, an image', () => {
    const ref = { kind: 'issue' as const, repo: 'a/b', number: 7, label: '#7' }
    expect(decodeIntent({ type: 'ref.show', ref })).toEqual({ type: 'ref.show', ref })
    expect(
      decodeIntent({ type: 'image.open', mime: 'image/png', data: 'AAA', name: null }),
    ).toMatchObject({ type: 'image.open', name: null })
    expect(decodeIntent({ type: 'ref.show', ref: { kind: 'nothing' } })).toBeNull()
  })

  test('refuses an answer of an unknown kind', () => {
    expect(
      decodeIntent({ type: 'answer', session: 's', ask: '1', answer: { kind: 'maybe' } }),
    ).toBeNull()
  })
})

// A page that took its snapshot before localixd answered got the account, the machine and the
// rest only as ops: one the decoder did not name dropped its whole batch, so the editor's page
// never saw remote access while signed out (TERM-150).
test('takes every op the host posts after the snapshot', () => {
  const later = [
    'flags',
    'favourites',
    'projects',
    'machine',
    'system',
    'devices',
    'account',
    'log',
  ]
  for (const name of later) {
    expect([name, decodeHostMessage({ type: 'ops', ops: [{ op: name }] })]).not.toEqual([
      name,
      null,
    ])
  }
})

describe('decodeHostMessage', () => {
  test('takes ops with known names and refuses an unknown one', () => {
    expect(decodeHostMessage({ type: 'ops', ops: [{ op: 'row.remove', id: 's' }] })).not.toBeNull()
    expect(decodeHostMessage({ type: 'ops', ops: [{ op: 'explode' }] })).toBeNull()
  })

  test('takes a route and refuses one without its session', () => {
    expect(decodeHostMessage({ type: 'route', route: { kind: 'home' } })).not.toBeNull()
    expect(decodeHostMessage({ type: 'route', route: { kind: 'session' } })).toBeNull()
  })

  test('takes suggestions, inserted parts, the editor and link hits', () => {
    const mentions = {
      type: 'mentions',
      query: 3,
      partial: false,
      crumbs: [
        { scope: null, label: '@' },
        { scope: 'dir:/src', label: 'src' },
      ],
      results: [
        {
          ref: { kind: 'file', path: '/a', lines: null },
          scope: null,
          label: 'a',
          detail: '',
          group: 'files',
          icon: 'file',
        },
        {
          ref: null,
          scope: 'git',
          label: 'Git',
          detail: '',
          group: 'kinds',
          icon: 'git',
        },
      ],
    } as const
    expect(decodeHostMessage(mentions) as unknown).toEqual(mentions)
    const insert = { type: 'insert', parts: [{ kind: 'text', text: 'x' }] }
    expect(decodeHostMessage(insert)).not.toBeNull()
    const editor = {
      type: 'editor',
      editor: { path: '/a.ts', label: 'a.ts', language: 'typescript', selection: null },
    }
    expect(decodeHostMessage(editor)).not.toBeNull()
    expect(decodeHostMessage({ type: 'editor', editor: null })).not.toBeNull()
    const links = {
      type: 'links',
      base: '/w',
      hits: [
        { text: 'src/a.ts:3', path: '/w/src/a.ts', lines: { start: 3, end: 3 }, folder: false },
      ],
    }
    expect(decodeHostMessage(links)).not.toBeNull()
  })

  test('refuses a suggestion in an unknown group and a symbol of an unknown kind', () => {
    const ref = { kind: 'file', path: '/a', lines: null }
    const row = { ref, label: 'a', detail: '', group: 'elsewhere' }
    expect(
      decodeHostMessage({ type: 'mentions', query: 1, partial: false, results: [row] }),
    ).toBeNull()
    const symbol = {
      kind: 'symbol',
      path: '/a',
      lines: { start: 1, end: 2 },
      name: 'x',
      symbol: 'gizmo',
    }
    expect(
      decodeIntent({
        type: 'prompt',
        session: 's',
        key: 'k',
        parts: [{ kind: 'ref', ref: symbol }],
      }),
    ).toBeNull()
  })
})

test('what the host says over the composer is its words, nothing else', () => {
  expect(
    decodeHostMessage({ type: 'said', text: "a.bin wasn't attached: it is over 20 MB" }),
  ).toEqual({ type: 'said', text: "a.bin wasn't attached: it is over 20 MB" })
  expect(decodeHostMessage({ type: 'said' })).toBeNull()
  expect(decodeHostMessage({ type: 'said', text: 3 })).toBeNull()
})

const wheel = (by: number, x: number) =>
  decodeIntent({ type: 'term.keys', pane: null, keys: [{ type: 'wheel', by, x, y: 0 }] })
const size = (cols: unknown) => decodeIntent({ type: 'term.size', pane: null, cols, rows: 24 })
const find = (text: string) =>
  decodeIntent({
    type: 'term.find',
    pane: null,
    find: { type: 'query', text, case: false },
  })

describe('a terminal key', () => {
  test('a wheel over a terminal cell decodes, its rows whole', () => {
    const intent = {
      type: 'term.keys',
      pane: null,
      keys: [{ type: 'wheel', by: -3, x: 4, y: 10 }],
    }
    expect(decodeIntent(intent) as unknown).toEqual(intent)
    const half = { ...intent, keys: [{ type: 'wheel', by: 0.5, x: 4, y: 10 }] }
    expect(decodeIntent(half)).toBeNull()
  })

  test('a wheel stays within a thousand rows and its cell on the screen', () => {
    for (const by of [-1000, 1000]) expect(wheel(by, 999)).not.toBeNull()
    for (const by of [-1001, 1001]) expect(wheel(by, 0)).toBeNull()
    for (const x of [-1, 1000, 1.5]) expect(wheel(1, x)).toBeNull()
  })
})

describe('what the daemon would refuse of a terminal is refused here', () => {
  test('a size is 1 to 1000 whole cells', () => {
    for (const cols of [1, 1000]) expect(size(cols)).not.toBeNull()
    for (const cols of [0, 1001, 80.5, '80']) expect(size(cols)).toBeNull()
  })

  test('a find looks for 1 to 1024 characters, counted as a person counts them', () => {
    for (const text of ['a', ' ', '😀'.repeat(1024)]) expect(find(text)).not.toBeNull()
    for (const text of ['', 'a'.repeat(1025), '😀'.repeat(1025)]) expect(find(text)).toBeNull()
  })
})
