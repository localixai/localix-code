/**
 * The project's files read through localixd, against a stand-in daemon: what a path is, a picked
 * file's bytes, a folder's entries and a search by name; a path outside every project folder is
 * neither read nor written, and the person is told so once, in words. Nothing here reads the
 * disk: the stand-in answers what no disk holds.
 */
import { describe, expect, test } from 'bun:test'

import { standIn } from '@localix-code/runtime'

import { ProjectFiles } from '../src/project/project-files.ts'

type Answer = (params: Record<string, unknown>) => unknown

const refusal = (code: number, kind?: string) =>
  Object.assign(new Error('refused'), { code, ...(kind === undefined ? {} : { data: { kind } }) })

function files(answers: Record<string, Answer>, roots = ['/w/shop']) {
  const asked: { method: string; params: unknown }[] = []
  const said: string[] = []
  const request = standIn(async (method, params) => {
    asked.push({ method, params })
    const answer = answers[method.replace('_ai.localix/', '')]
    if (answer === undefined) throw new Error(`not expected: ${method}`)
    return answer(params as Record<string, unknown>)
  })
  const project = new ProjectFiles(
    request,
    () => roots,
    (text) => said.push(text),
  )
  return { project, asked, said }
}

const READ = { size: 3, modified: 1, hash: 'h1', binary: false, tooLarge: false }

describe('what is at a path', () => {
  test('a folder lists, a file is not a folder, nothing is there is none', async () => {
    const { project, asked } = files({
      'files/list': ({ path }) => {
        if (path === 'src') return { entries: [] }
        if (path === 'a.ts') throw refusal(-32602, 'not-a-folder')
        throw refusal(-32002)
      },
    })
    expect(await project.found('/w/shop/src')).toBe('folder')
    expect(await project.found('/w/shop/a.ts')).toBe('file')
    expect(await project.found('/w/shop/gone.ts')).toBe('none')
    expect(asked[0]).toEqual({
      method: '_ai.localix/files/list',
      params: { root: '/w/shop', path: 'src' },
    })
  })

  test('another failure is not taken for a missing file', async () => {
    const { project } = files({
      'files/list': () => {
        throw new Error('localixd is not connected')
      },
    })
    expect(project.found('/w/shop/a.ts')).rejects.toThrow('not connected')
  })
})

describe('a file the person picked', () => {
  test('its bytes come from localixd', async () => {
    const { project, asked } = files({
      'files/read': () => ({
        ...READ,
        size: 3,
        data: Buffer.from([137, 80, 78]).toString('base64'),
      }),
    })
    const read = await project.picked('/Users/ann/Desktop/shot.png')
    expect(read).toEqual({ folder: false, size: 3, bytes: Uint8Array.from([137, 80, 78]) })
    expect(asked[0]?.params).toEqual({ root: '/Users/ann/Desktop', path: 'shot.png', bytes: true })
  })

  test('a folder is a folder', async () => {
    const { project } = files({
      'files/read': () => {
        throw refusal(-32602, 'not-a-file')
      },
    })
    expect(await project.picked('/w/shop/src')).toEqual({ folder: true })
  })
})

describe('the @ list', () => {
  test('a folder’s files and folders, links by what they point at', async () => {
    const { project } = files({
      'files/list': () => ({
        entries: [
          { name: 'a.ts', kind: 'file' },
          { name: 'src', kind: 'dir' },
          { name: 'docs', kind: 'link', target: 'dir' },
          { name: 'sock', kind: 'other' },
        ],
      }),
    })
    expect(await project.entries('/w/shop')).toEqual([
      { name: 'a.ts', folder: false },
      { name: 'src', folder: true },
      { name: 'docs', folder: true },
    ])
    expect(await project.entries('/etc')).toEqual([])
  })

  test('a search by name in every folder', async () => {
    const { project } = files(
      {
        'files/search': () => ({
          matches: [
            { path: 'cart.ts', kind: 'file' },
            { path: 'src', kind: 'dir' },
          ],
        }),
      },
      ['/w/shop', '/w/api'],
    )
    expect(await project.search('cart', 3)).toEqual([
      { path: '/w/shop/cart.ts', folder: false },
      { path: '/w/shop/src', folder: true },
      { path: '/w/api/cart.ts', folder: false },
    ])
  })
})

describe('outside the project folders', () => {
  test('an agent’s path outside is not read, and the person is told once', async () => {
    const { project, asked, said } = files({ 'files/read': () => ({ ...READ, text: 'secret' }) })
    expect(await project.read('/Users/ann/.ssh/id_ed25519')).toBeNull()
    expect(await project.read('/Users/ann/.ssh/id_ed25519')).toBeNull()
    expect(await project.read('/w/shop/../../etc/passwd')).toBeNull()
    expect(asked).toEqual([])
    expect(said).toEqual([
      'Localix Code did not read /Users/ann/.ssh/id_ed25519: it is outside the workspace and the chats’ folders.'.replace(
        '’',
        "'",
      ),
      'Localix Code did not read /w/shop/../../etc/passwd: it is outside the workspace and the chats’ folders.'.replace(
        '’',
        "'",
      ),
    ])
  })

  test('nor written', async () => {
    const { project, asked, said } = files({})
    expect(await project.write('/etc/hosts', 'old', 'new')).toBe(false)
    expect(asked).toEqual([])
    expect(said[0]).toContain('did not change /etc/hosts')
  })

  test('inside, the text comes from localixd', async () => {
    const { project } = files({ 'files/read': () => ({ ...READ, text: 'from the daemon' }) })
    expect(await project.read('/w/shop/a.ts')).toBe('from the daemon')
  })
})
