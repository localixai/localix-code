//! What the app's host does with the page's intents: a message's chips read through the window
//! as it goes, the `@` list from the window's sources and localixd's search, written paths
//! linked through the window, a file opened in the project, and what the app has no place for
//! answered quietly instead of left waiting.
import { describe, expect, test } from 'bun:test'
import type { CoreIntent, DraftPart, HostMessage, Intent, PromptKey, SessionId } from '@localix-code/contracts'
import { promptKey, sessionId } from '@localix-code/contracts'
import { intentHandlers, routeIntent } from '@localix-code/runtime'
import { appIntents } from './intents'
import { TAB } from './client'
import { createWindow } from './window'

function rig(search: (query: string) => Promise<readonly { path: string; kind: 'file' | 'dir' }[]> = async () => []) {
  const asks: Record<string, unknown>[] = []
  const posted: HostMessage[] = []
  const core: CoreIntent[] = []
  const copied: string[] = []
  const window = createWindow((ask) => asks.push(ask))
  const toCore = (_view: unknown, intent: CoreIntent) => core.push(intent)
  const handlers = intentHandlers(appIntents({
    window,
    send: (ask) => asks.push(ask),
    post: (message) => posted.push(message),
    toCore,
    search,
    folder: () => '/p',
    copy: (text) => copied.push(text),
    log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
  }), toCore)
  const act = (intent: Intent) => routeIntent(handlers, TAB, intent)
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
  return { asks, posted, core, copied, window, act, settle }
}

const session = sessionId('s1') as SessionId
const key = (name: string) => promptKey(name) as PromptKey

describe('appIntents', () => {
  test('a message goes with its changes chip read through the window', async () => {
    const { asks, core, window, act, settle } = rig()
    const parts: DraftPart[] = [
      { kind: 'text', text: 'Review this' },
      { kind: 'ref', ref: { kind: 'changes', folder: '/p', scope: 'working' } },
    ]
    act({ type: 'prompt', session, key: key('k1'), parts })
    await settle()
    expect(asks).toEqual([{ llx: 'context', source: 'changes', id: 1 }])
    window.frame('context', { id: 1, text: 'diff --git a b' })
    await settle()
    await settle()
    expect(core).toHaveLength(1)
    const sent = core[0]
    if (sent?.type !== 'prompt') throw new Error('no prompt reached the core')
    expect(sent.parts[0]).toEqual({ kind: 'text', text: 'Review this' })
    expect(sent.parts[1]).toMatchObject({ kind: 'context', text: 'diff --git a b' })
  })

  test('the selection chip takes the text the window told with the editor', async () => {
    const { core, window, act, settle } = rig()
    window.frame('editor', { path: '/p/a.ts', lines: { start: 3, end: 4 }, text: 'const a = 1' })
    act({ type: 'prompt', session, key: key('k2'),
      parts: [{ kind: 'ref', ref: { kind: 'selection', path: '/p/a.ts', lines: { start: 3, end: 4 } } }] })
    await settle()
    await settle()
    expect(core[0]?.type === 'prompt' && core[0].parts[0]).toMatchObject({ kind: 'snippet', text: 'const a = 1' })
  })

  test('the @ list offers the sources and then the files localixd finds', async () => {
    const { posted, window, act, settle } = rig(async (query) =>
      query === 'ret' ? [{ path: 'src/retry.ts', kind: 'file' }, { path: 'src', kind: 'dir' }] : [])
    window.frame('sources', { changes: { count: 2, folder: '/p' }, terminal: { title: 'zsh' }, commits: [] })
    act({ type: 'mentions', query: 7, text: '', scope: null })
    await settle()
    const top = posted.at(-1)
    if (top?.type !== 'mentions') throw new Error('no mentions')
    expect(top.query).toBe(7)
    expect(top.results.map((row) => row.label)).toEqual(['Changes', 'Terminal'])
    act({ type: 'mentions', query: 8, text: 'ret', scope: null })
    await settle()
    const found = posted.at(-1)
    if (found?.type !== 'mentions') throw new Error('no mentions')
    expect(found.results.map((row) => [row.label, row.detail, row.ref])).toEqual([
      ['retry.ts', 'src', { kind: 'file', path: '/p/src/retry.ts', lines: null }],
      ['src', '', { kind: 'folder', path: '/p/src' }],
    ])
  })

  test('the commits level lists the window\'s newest commits', async () => {
    const { posted, window, act, settle } = rig()
    window.frame('sources', { changes: { count: 0, folder: '/p' }, commits: [{ sha: 'abc1234def', subject: 'Fix retry', when: 1 }] })
    act({ type: 'mentions', query: 1, text: '', scope: null })
    await settle()
    const top = posted.at(-1)
    if (top?.type !== 'mentions') throw new Error('no mentions')
    expect(top.results.map((row) => [row.label, row.scope])).toEqual([['Commits', 'commits']])
    act({ type: 'mentions', query: 2, text: '', scope: 'commits' })
    await settle()
    const level = posted.at(-1)
    if (level?.type !== 'mentions') throw new Error('no mentions')
    expect(level.crumbs).toEqual([{ scope: 'commits', label: 'Commits' }])
    expect(level.results[0]?.ref).toEqual({ kind: 'commit', folder: '/p', hash: 'abc1234def', label: 'abc1234 Fix retry' })
  })

  test('written paths are linked through the window, with their lines', async () => {
    const { asks, posted, window, act, settle } = rig()
    act({ type: 'links', base: '/p', candidates: ['src/a.ts:12', 'gone.ts', 'https://x.dev'] })
    await settle()
    expect(asks).toEqual([{ llx: 'exists', paths: ['src/a.ts', 'gone.ts'], base: '/p', id: 1 }])
    window.frame('exists', { id: 1, hits: { 'src/a.ts': { path: '/p/src/a.ts', kind: 'file' } } })
    await settle()
    expect(posted.at(-1)).toEqual({ type: 'links', base: '/p', hits: [
      { text: 'src/a.ts:12', path: '/p/src/a.ts', lines: { start: 12, end: 12 }, folder: false },
      { text: 'gone.ts', path: null, lines: null, folder: false },
      { text: 'https://x.dev', path: null, lines: null, folder: false },
    ] })
  })

  test('a file opens in the project at its line; a copy goes to the clipboard', () => {
    const { asks, copied, act } = rig()
    act({ type: 'file.open', path: 'src/a.ts', lines: { start: 4, end: 6 }, side: false })
    act({ type: 'ref.show', ref: { kind: 'file', path: '/p/b.ts', lines: null } })
    act({ type: 'copy', text: 'npm test' })
    expect(asks).toEqual([{ llx: 'open', path: 'src/a.ts', line: 4 }, { llx: 'open', path: '/p/b.ts' }])
    expect(copied).toEqual(['npm test'])
  })

  test('review puts the uncommitted changes in the field with what to do, and focuses it', () => {
    const { posted, window, act } = rig()
    window.frame('sources', { changes: { count: 3, folder: '/p' } })
    act({ type: 'changes.review' })
    expect(posted).toEqual([
      { type: 'insert', parts: [
        { kind: 'ref', ref: { kind: 'changes', folder: '/p', scope: 'working' } },
        { kind: 'text', text: ' Review these changes.' },
      ] },
      { type: 'focus' },
    ])
  })

  test('a folder pick the app has no place for is answered with nothing', () => {
    const { posted, act } = rig()
    act({ type: 'pick', request: 3, what: 'folder', session: null, option: null })
    expect(posted).toEqual([{ type: 'picked', request: 3, value: null }])
  })
})
