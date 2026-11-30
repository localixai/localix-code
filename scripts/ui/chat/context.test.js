//! The host's frames and the draft's refs: the editor's file is taken unless left out, paths are
//! asked of the host once and together, and a drop attaches only what is there.
import { expect, test } from 'bun:test'
import { contextState, createContext } from './context'

function harness() {
  let state = { folder: '/p', ...contextState() }
  const sent = []
  const context = createContext({ read: () => state, patch: (data) => { state = { ...state, ...data } },
    send: (message) => sent.push(message) })
  return { context, sent, state: () => state }
}
const editor = { path: '/p/a.rs', name: 'a.rs', lines: { start: 2, end: 4 }, cols: null, text: 'fn a()' }

test('the editor\'s selection goes with the message unless left out, until the selection changes', () => {
  const { context, state } = harness()
  context.frame('editor', editor)
  expect(context.implicit()).toEqual({ ref: { kind: 'file', path: '/p/a.rs', lines: { start: 2, end: 4 }, text: 'fn a()' },
    skipped: false })
  context.toggleImplicit()
  expect(context.implicit().skipped).toBe(true)
  context.frame('editor', { ...editor })
  expect(context.implicit().skipped).toBe(true)
  context.frame('editor', { ...editor, lines: { start: 5, end: 5 }, text: 'x' })
  expect(context.implicit().skipped).toBe(false)
  context.attach([{ kind: 'folder', path: '/p/src' }])
  expect(context.take().map((ref) => ref.kind)).toEqual(['file', 'folder'])
  expect(state().refs).toEqual([])
  context.toggleImplicit()
  expect(context.take()).toEqual([])
  expect(context.implicit().skipped).toBe(false)
})

test('paths are asked of the host in one message and kept', async () => {
  const { context, sent } = harness()
  const heard = []
  context.exists.subscribe(() => heard.push(context.exists.hit('a.rs')))
  context.exists.ask(['a.rs'])
  context.exists.ask(['a.rs', 'b.rs'])
  await Promise.resolve()
  expect(sent).toEqual([{ llx: 'exists', id: 1, paths: ['a.rs', 'b.rs'], base: '/p' }])
  context.exists.ask(['a.rs'])
  await Promise.resolve()
  expect(sent).toHaveLength(1)
  context.frame('exists', { id: 1, hits: { 'a.rs': { path: '/p/a.rs', kind: 'file' }, 'b.rs': null } })
  expect(heard).toEqual([{ path: '/p/a.rs', kind: 'file' }])
  expect(context.exists.hit('b.rs')).toBeNull()
  expect(context.exists.hit('c.rs')).toBeUndefined()
})

test('a drop attaches folders at once and files the host found, and leaves out the rest', async () => {
  const { context, sent, state } = harness()
  context.frame('dropped', { paths: ['/p/src/', '/p/a.rs', '/p/gone.rs', 'relative.rs'] })
  expect(state().refs).toEqual([{ kind: 'folder', path: '/p/src' }])
  expect(sent).toEqual([{ llx: 'exists', id: 1, paths: ['/p/a.rs', '/p/gone.rs'], base: '/p' }])
  context.frame('exists', { id: 1, hits: { '/p/a.rs': { path: '/p/a.rs', kind: 'file' }, '/p/gone.rs': null } })
  await Promise.resolve()
  expect(state().refs.map((ref) => ref.path)).toEqual(['/p/src', '/p/a.rs'])
})

test('a file opens through the host, which keeps the message from localixd', () => {
  const { context, sent, state } = harness()
  context.reveal('/p/a.rs', 12)
  context.reveal('/p/src')
  expect(sent).toEqual([{ llx: 'open', path: '/p/a.rs', line: 12 }, { llx: 'open', path: '/p/src' }])
  context.frame('sources', { changes: { count: 3, folder: 'p' }, terminal: null, commits: [] })
  context.frame('icons', { file: 'file', folder: 'folder', names: {}, exts: {}, svgs: {} })
  expect([state().sources.changes.count, state().glyphs.file]).toEqual([3, 'file'])
  expect(context.frame('recv', {})).toBe(false)
})

test('a source is asked of the host as the message goes, by its id, and a refusal says which', async () => {
  const { context, sent } = harness()
  const changes = { kind: 'context', source: 'changes', label: 'Changes', detail: 'p', ref: null }
  const going = context.blocks('Look', [changes])
  expect(sent.at(-1)).toEqual({ llx: 'context', id: 1, source: 'changes' })
  context.frame('context', { id: 1, text: 'diff', truncated: false })
  expect((await going)[1].resource.text).toBe('diff')
  const refused = context.blocks('', [changes])
  context.frame('context', { id: 2, error: 'no Git' })
  await expect(refused).rejects.toThrow('Changes could not be attached: no Git')
  expect(await context.blocks('Words', [])).toEqual([{ type: 'text', text: 'Words' }])
  context.show({ kind: 'context', source: 'terminal' })
  context.show({ kind: 'context', source: 'commit' })
  expect(sent.slice(-2)).toEqual([{ llx: 'show', what: 'terminal' }, { llx: 'show', what: 'git' }])
})
