//! The window's side of the chat: an ask goes out with its id and is answered by the frame that
//! names it, the second of two asks answered first still reaching its own, a source the window
//! cannot read rejected with its reason, and what the window tells unasked (the editor, the
//! sources) kept for the host's intents.
import { describe, expect, test } from 'bun:test'
import { createWindow } from './window'

const sent = () => {
  const asks: Record<string, unknown>[] = []
  return { asks, send: (ask: Record<string, unknown>) => asks.push(ask) }
}

describe('createWindow', () => {
  test('exists asks once for the paths and answers each, null where none is', async () => {
    const { asks, send } = sent()
    const window = createWindow(send)
    const found = window.exists(['src/a.ts', 'gone.ts'], '/p')
    expect(asks).toEqual([{ llx: 'exists', id: 1, paths: ['src/a.ts', 'gone.ts'], base: '/p' }])
    expect(window.frame('exists', { id: 1, hits: { 'src/a.ts': { path: '/p/src/a.ts', kind: 'file' }, 'gone.ts': null } })).toBe(true)
    expect(await found).toEqual({ 'src/a.ts': { path: '/p/src/a.ts', folder: false }, 'gone.ts': null })
  })

  test('two context asks answered out of order each get their own text', async () => {
    const { asks, send } = sent()
    const window = createWindow(send)
    const changes = window.context('changes')
    const commit = window.context('commit', 'abc123')
    expect(asks[1]).toEqual({ llx: 'context', id: 2, source: 'commit', ref: 'abc123' })
    window.frame('context', { id: 2, text: 'commit abc123' })
    window.frame('context', { id: 1, text: 'diff' })
    expect(await commit).toBe('commit abc123')
    expect(await changes).toBe('diff')
  })

  test('a source the window cannot read is rejected with its reason', async () => {
    const window = createWindow(() => {})
    const asked = window.context('terminal')
    window.frame('context', { id: 1, error: 'no terminal' })
    await expect(asked).rejects.toThrow('no terminal')
  })

  test('the editor and the sources are kept as the window tells them', () => {
    const window = createWindow(() => {})
    window.frame('editor', { path: '/p/a.ts', lines: { start: 3, end: 9 }, text: 'x' })
    window.frame('sources', { changes: { count: 2, folder: '/p' }, terminal: { title: 'zsh' },
      commits: [{ sha: 'abc1234', subject: 'Fix', when: 1 }] })
    expect(window.editor()).toEqual({ path: '/p/a.ts', lines: { start: 3, end: 9 }, text: 'x' })
    expect(window.sources()).toEqual({ changes: 2, folder: '/p', terminal: 'zsh',
      commits: [{ sha: 'abc1234', subject: 'Fix' }], git: null })
    window.frame('editor', null)
    expect(window.editor()).toBeNull()
  })

  test('a new sources frame is heard by who listens, until they stop', () => {
    const window = createWindow(() => {})
    let heard = 0
    const stop = window.subscribe(() => heard++)
    window.frame('sources', { git: { branch: 'main', head: 'abc', branches: ['main'] } })
    expect(window.sources().git?.branch).toBe('main')
    stop()
    window.frame('sources', {})
    expect(heard).toBe(1)
  })

  test('a frame of another kind is not the window side\'s', () => {
    expect(createWindow(() => {}).frame('recv', {})).toBe(false)
  })

  test('a new link drops what was asked of the last one', async () => {
    const window = createWindow(() => {})
    const asked = window.context('changes')
    window.reset()
    await expect(asked).rejects.toThrow('linked again')
  })
})
