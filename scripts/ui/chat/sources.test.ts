//! What the chat attaches besides files, pure: the host's `sources` read, each source as a chip's
//! ref, its address in a message and the way back, and the rows the `@` list offers.
import { expect, test } from 'bun:test'
import { commitRows, contextOf, contextUri, readSources, sourceRef, sourceRows, type SourceRow } from './sources'
import { sure } from '../test-page'

/** The ref a row attaches, or none for a level. */
const refIn = (row: SourceRow | undefined) => row?.kind === 'source' ? row.ref : null

const told = readSources({
  changes: { count: 3, folder: 'app' }, terminal: { title: 'zsh' },
  commits: [{ sha: '0123456789abcdef', subject: 'Fix the tree', when: 1764460800 },
    { sha: 'fedcba9876543210', subject: 'Add the list', when: 1764374400 }],
})

test('what the host tells is read whole, and nothing when it tells nothing', () => {
  expect(readSources(null)).toEqual({ changes: { count: 0, folder: '' }, terminal: null, commits: [], git: null })
  expect(readSources({ changes: { count: -2 }, terminal: {}, commits: [{ sha: 7 }, null] }))
    .toEqual({ changes: { count: 0, folder: '' }, terminal: null, commits: [], git: null })
  expect(told.commits.map((commit) => commit.subject)).toEqual(['Fix the tree', 'Add the list'])
})

test('a source is a chip named for what it is, its detail quieter beside it', () => {
  expect(sourceRef('changes', told)).toEqual({ kind: 'context', source: 'changes', label: 'Changes', detail: 'app', ref: null })
  expect(sourceRef('terminal', told)).toEqual({ kind: 'context', source: 'terminal', label: 'Terminal', detail: 'zsh', ref: null })
  expect(sourceRef('commit', told, told.commits[0])).toEqual({
    kind: 'context', source: 'commit', label: '0123456', detail: 'Fix the tree', ref: '0123456789abcdef' })
  expect(sourceRef('terminal', readSources({}))).toBeNull()
  expect(sourceRef('changes', readSources({}))).toBeNull()
})

test('a source\'s address reads back into the same chip', () => {
  for (const ref of [sourceRef('changes', told), sourceRef('terminal', told), sourceRef('commit', told, told.commits[1])]
    .map((each) => sure(each, 'the source'))) {
    const uri = contextUri(ref)
    expect(uri.startsWith(`localix-context://${ref.source}/`)).toBe(true)
    expect(contextOf(uri)).toEqual(ref)
  }
  expect(contextUri({ kind: 'context', source: 'terminal', label: 'Terminal', detail: 'a/b c', ref: null }))
    .toBe('localix-context://terminal/a%2Fb%20c')
  expect(contextOf('file:///a.rs')).toBeNull()
  expect(contextOf('localix-context://weather/today')).toBeNull()
})

test('the @ list offers the changes, the terminal and the commits first, narrowed by what is typed', () => {
  expect(sourceRows(told, '').map((row) => [row.name, row.kind])).toEqual(
    [['Changes', 'source'], ['Terminal', 'source'], ['Commits', 'commits']])
  expect(sourceRows(told, 'term').map((row) => row.name)).toEqual(['Terminal'])
  expect(sourceRows(told, 'cmt').map((row) => row.name)).toEqual(['Commits'])
  expect(sourceRows(readSources({ changes: { count: 0, folder: 'app' } }), '')).toEqual([])
  expect(sourceRows(told, 'src/a')).toEqual([])
})

test('the commits level lists each by its subject and short name, narrowed by either', () => {
  expect(commitRows(told, '').map((row) => [row.name, row.about])).toEqual(
    [['Fix the tree', '0123456'], ['Add the list', 'fedcba9']])
  expect(commitRows(told, 'list').map((row) => row.name)).toEqual(['Add the list'])
  expect(commitRows(told, 'fedc').map((row) => row.name)).toEqual(['Add the list'])
  expect(refIn(commitRows(told, '')[0])).toEqual(sourceRef('commit', told, told.commits[0]))
})
