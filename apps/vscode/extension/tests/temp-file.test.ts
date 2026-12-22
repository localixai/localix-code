/**
 * The chat's temporary files are the person's alone: their folder is made closed to others, and
 * one that is already there is taken only when it is a real folder of this person's that nobody
 * else can enter. Anything else is refused, and nothing is written.
 */
import { chmod, mkdir, mkdtemp, readdir, rm, stat, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { standInVscode } from './support/vscode.ts'

standInVscode({ Uri: { file: (fsPath: string) => ({ fsPath }) } })
const { tempFile } = await import('../src/editor/temp-file.ts')

const real = process.env['TMPDIR']
const bytes = new TextEncoder().encode('hello')
let dir = ''
let root = ''

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'localix-temp-file-'))
  process.env['TMPDIR'] = dir
  root = join(dir, `localix-acp-${process.getuid?.() ?? 'user'}`)
})
afterEach(async () => {
  if (real === undefined) delete process.env['TMPDIR']
  else process.env['TMPDIR'] = real
  await rm(dir, { recursive: true, force: true })
})

const mode = async (path: string): Promise<number> => (await stat(path)).mode & 0o777

/** Why a file was not kept, '' when it was. */
const refusal = (): Promise<string> =>
  tempFile('dropped', 'a.txt', bytes).then(
    () => '',
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  )

describe('a temporary file of the chat', () => {
  test('is in a folder of the person’s own, the same for the same bytes', async () => {
    const { fsPath } = await tempFile('dropped', 'a.txt', bytes)
    expect(fsPath.startsWith(`${root}/dropped/`)).toBe(true)
    expect([await mode(root), await mode(fsPath)]).toEqual([0o700, 0o600])
    expect((await tempFile('dropped', 'a.txt', bytes)).fsPath).toBe(fsPath)
  })

  test('is not written into a folder others may enter', async () => {
    await mkdir(root)
    await chmod(root, 0o777)
    expect(await refusal()).toContain(root)
    expect(await readdir(root)).toEqual([])
  })

  test('is not written through a link to another folder', async () => {
    const other = join(dir, 'other')
    await mkdir(other, { mode: 0o700 })
    await symlink(other, root)
    expect(await refusal()).toContain(root)
    expect(await readdir(other)).toEqual([])
  })

  test('is not written into a folder of another person’s', async () => {
    const { getuid } = process
    const uid = getuid?.() ?? 0
    // The folder keeps its owner; the person of the editor is another one.
    process.getuid = () => uid + 1
    const theirs = join(dir, `localix-acp-${uid + 1}`)
    await mkdir(theirs, { mode: 0o700 })
    try {
      expect(await refusal()).toContain(theirs)
    } finally {
      if (getuid !== undefined) process.getuid = getuid
    }
    expect(await readdir(theirs)).toEqual([])
  })
})
