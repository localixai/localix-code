/**
 * A chat inside the web's workspace: a path written in a reply is a link when localixd lists it
 * inside the chat's folder; a file, a folder, a chip and a turn's changes become the workspace's
 * asks, at their paths in the project; a path outside the project is told, never shown.
 */
import { describe, expect, test } from 'bun:test'

import type { HostMessage, ViewId, WorkspaceAsk } from '@localix-code/contracts'

import { standIn } from '../src/daemon-files.ts'
import { hostAbilities } from '../src/intent-router.ts'
import { pageIntents } from '../src/loopback/intents.ts'
import { fullPath, linkHits } from '../src/loopback/links.ts'
import { projectPath, workspaceAnswers, workspacePorts } from '../src/loopback/workspace-shows.ts'

const ROOT = '/work/shop'
const VIEW = 'web' as ViewId

/** A daemon whose folders hold `tree` (each folder's entries, a trailing `/` for a folder). Like
 *  localixd it judges where a path really leads: `leaving`'s folders are symlinks out of the
 *  project, listed as a root of their own and refused as a path under another. */
function daemon(
  tree: Readonly<Record<string, readonly string[]>>,
  leaving: readonly string[] = [],
) {
  const listed: string[] = []
  const request = standIn(async (method, params) => {
    const { root, path } = params as { readonly root: string; readonly path: string }
    if (method !== '_ai.localix/files/list') return {}
    listed.push(`${root}|${path}`)
    const dir = path === '' ? root : `${root}/${path}`
    if (path !== '' && leaving.includes(dir)) throw new Error('outside the root')
    const names = tree[dir]
    if (names === undefined) throw new Error('no such folder')
    const entries = names.map((name) => ({
      name: name.replace(/\/$/, ''),
      kind: name.endsWith('/') ? 'dir' : 'file',
      modified: 0,
    }))
    return { entries, truncated: false }
  })
  return { request, listed }
}

const silent = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
}

function answers(tree: Readonly<Record<string, readonly string[]>> = {}) {
  const asked: WorkspaceAsk[] = []
  const posted: HostMessage[] = []
  const warned: string[] = []
  const { request } = daemon(tree)
  const made = workspaceAnswers({
    request,
    post: (message) => posted.push(message),
    root: ROOT,
    ask: (ask) => asked.push(ask),
    log: { ...silent, warn: (text) => warned.push(text) },
  })
  return { made, asked, posted, warned }
}

describe('paths', () => {
  test('a path is taken against the folder, its dots read', () => {
    expect(fullPath(ROOT, 'src/../lib/./a.ts')).toBe('/work/shop/lib/a.ts')
    expect(fullPath(ROOT, '/etc/hosts')).toBe('/etc/hosts')
    expect(fullPath('/a', '../../b')).toBeNull()
  })

  test("the project names a path by its own: '' for itself, none outside", () => {
    expect(projectPath(ROOT, '/work/shop/src/a.ts')).toBe('src/a.ts')
    expect(projectPath(ROOT, './src/a.ts')).toBe('src/a.ts')
    expect(projectPath(ROOT, ROOT)).toBe('')
    expect(projectPath(ROOT, '/work/other/a.ts')).toBeNull()
  })
})

describe('links in a reply', () => {
  test('a written path is a link when its folder lists it, with its lines', async () => {
    const { request, listed } = daemon({ [`${ROOT}/src`]: ['a.ts', 'lib/'] })
    const hits = await linkHits(request, ROOT, ['src/a.ts:12', 'src/lib', 'src/gone.ts', 'a word'])
    expect(hits).toEqual([
      {
        text: 'src/a.ts:12',
        path: `${ROOT}/src/a.ts`,
        lines: { start: 12, end: 12 },
        folder: false,
      },
      { text: 'src/lib', path: `${ROOT}/src/lib`, lines: null, folder: true },
      { text: 'src/gone.ts', path: null, lines: null, folder: false },
      { text: 'a word', path: null, lines: null, folder: false },
    ])
    expect(listed).toEqual([`${ROOT}|src`])
  })

  test('a path under a symlink that leaves the project is no link, its folder never a root', async () => {
    const { request, listed } = daemon({ [`${ROOT}/out`]: ['a.txt'] }, [`${ROOT}/out`])
    const hits = await linkHits(request, `${ROOT}/`, ['out/a.txt'])
    expect(listed).toEqual([`${ROOT}|out`])
    expect(hits).toEqual([{ text: 'out/a.txt', path: null, lines: null, folder: false }])
  })

  test('a written path to a link that leads to a folder is a folder', async () => {
    const request = standIn(async () => ({
      entries: [
        { name: 'docs', kind: 'link', target: 'dir', modified: 0 },
        { name: 'notes', kind: 'link', target: 'file', modified: 0 },
      ],
      truncated: false,
    }))
    const hits = await linkHits(request, ROOT, ['./docs', './notes'])
    expect(hits.map((hit) => [hit.path, hit.folder])).toEqual([
      [`${ROOT}/docs`, true],
      [`${ROOT}/notes`, false],
    ])
  })

  test("a path outside the chat's folder is never listed", async () => {
    const { request, listed } = daemon({ '/Users/me/Documents': ['secret.txt'] })
    const hits = await linkHits(request, ROOT, ['/Users/me/Documents/secret.txt', '../x.ts'])
    expect(hits.every((hit) => hit.path === null)).toBe(true)
    expect(listed).toEqual([])
  })

  test('the links answer is posted with the base it was asked for', async () => {
    const { made, posted } = answers({ [ROOT]: ['README.md'] })
    made.links(VIEW, { type: 'links', base: ROOT, candidates: ['README.md'] })
    await new Promise((done) => setTimeout(done, 0))
    expect(posted).toEqual([
      {
        type: 'links',
        base: ROOT,
        hits: [{ text: 'README.md', path: `${ROOT}/README.md`, lines: null, folder: false }],
      },
    ])
  })
})

describe('what the chat shows', () => {
  test('a file opens at its lines in the project, a folder shows in the tree', () => {
    const { made, asked } = answers()
    made['file.open'](VIEW, {
      type: 'file.open',
      path: `${ROOT}/src/a.ts`,
      lines: { start: 3, end: 4 },
      side: false,
    })
    made['file.reveal'](VIEW, { type: 'file.reveal', path: `${ROOT}/src` })
    expect(asked).toEqual([
      { kind: 'file', path: 'src/a.ts', lines: { start: 3, end: 4 } },
      { kind: 'reveal', path: 'src' },
    ])
  })

  test('a file outside the project opens by its absolute path; revealing an outside folder warns', () => {
    const { made, asked, warned } = answers()
    made['file.open'](VIEW, { type: 'file.open', path: '/etc/hosts', lines: null, side: false })
    made['file.open'](VIEW, {
      type: 'file.open',
      path: '../other/notes.md',
      lines: { start: 5, end: 5 },
      side: false,
    })
    made['file.reveal'](VIEW, { type: 'file.reveal', path: '/etc' })
    expect(asked).toEqual([
      { kind: 'file', path: '/etc/hosts', lines: null },
      { kind: 'file', path: '/work/other/notes.md', lines: { start: 5, end: 5 } },
    ])
    expect(warned).toHaveLength(1)
  })

  test('each chip shows its place: a file, a terminal, Git, an address, or nothing', () => {
    const { made, asked } = answers()
    const show = (ref: Parameters<(typeof made)['ref.show']>[1]['ref']) =>
      made['ref.show'](VIEW, { type: 'ref.show', ref })
    show({ kind: 'selection', path: 'src/a.ts', lines: { start: 1, end: 2 } })
    show({ kind: 'terminal', terminal: 't1' })
    show({ kind: 'changes', folder: ROOT, scope: 'working' })
    show({ kind: 'page', target: null, epoch: null, url: 'https://example.com', label: 'Example' })
    show({ kind: 'session', session: 's1', label: 'Other chat' })
    expect(asked).toEqual([
      { kind: 'file', path: 'src/a.ts', lines: { start: 1, end: 2 } },
      { kind: 'terminal', terminal: 't1' },
      { kind: 'git' },
      { kind: 'link', url: 'https://example.com' },
    ])
  })

  test("a turn's changes open as one tab of each file's diff", async () => {
    const asked: WorkspaceAsk[] = []
    const ports = workspacePorts(ROOT, (ask) => asked.push(ask))
    await ports.changes('Changes in Fix', [
      { path: `${ROOT}/a.ts`, before: 'one\ntwo\n', after: 'one\nthree\n' },
      { path: `${ROOT}/new.ts`, before: '', after: 'made\n' },
    ])
    const [only] = asked
    if (only?.kind !== 'compare') throw new Error('no compare')
    expect(only.title).toBe('Changes in Fix')
    expect(only.files.map((file) => [file.path, file.op, file.added, file.removed])).toEqual([
      ['a.ts', 'modify', 1, 1],
      ['new.ts', 'add', 1, 0],
    ])
  })
})

describe('what the chat shows of Git', () => {
  test("the changes chip and the new chat's Review show Git", () => {
    const { made, asked } = answers()
    made['changes.show'](VIEW, { type: 'changes.show' })
    made['changes.review'](VIEW, { type: 'changes.review' })
    expect(asked).toEqual([{ kind: 'git' }, { kind: 'git' }])
  })

  test('the branch chip shows Git with its branch menu open', () => {
    const { made, asked } = answers()
    made['branch.pick'](VIEW, { type: 'branch.pick', at: { x: 0, y: 0 } })
    expect(asked).toEqual([{ kind: 'branches' }])
  })

  test('a page with a workspace tells the chat it picks a branch, so the chip is drawn', () => {
    // As the web's machine host makes its answers: the shared ones, its own and the workspace's.
    const { request } = daemon({})
    const page = pageIntents(
      {
        feed: () => undefined,
        request,
        folder: () => ROOT,
        post: () => undefined,
        copy: async () => undefined,
        log: silent,
        readers: {},
        own: () => ({
          ...workspaceAnswers({
            request,
            post: () => undefined,
            root: ROOT,
            ask: () => {},
            log: silent,
          }),
        }),
      },
      VIEW,
    )
    const { intents } = hostAbilities({ answers: page, readers: { log: () => {} }, ports: {} })
    expect(intents).toEqual(
      expect.arrayContaining(['branch.pick', 'changes.show', 'changes.review']),
    )
  })
})
