/**
 * The drafts of a project's files, one per file across its tab's closing: a file opens through
 * the port, what is typed is kept, a save writes over the version opened, and the disk changing
 * underneath is told without the typed text being lost (docs/windows.md: a file's unsaved text
 * stays its draft).
 */
import { describe, expect, test } from 'bun:test'

import type { FilesPort, Opened, Saved } from '../src/files/files-port.ts'
import { draftOf, draftsOf } from '../src/editor/drafts.ts'

/** A project of files on a stand-in disk, its hashes counted up on each write. */
function disk(files: Record<string, string>) {
  const at = new Map(Object.entries(files).map(([path, text]) => [path, { text, hash: 'h0' }]))
  let n = 0
  const writes: { path: string; text: string; base: string | null }[] = []
  const port: FilesPort = {
    root: '/work/app',
    open: async (path): Promise<Opened> => {
      const file = at.get(path)
      return file === undefined ? { gone: true } : { ...file }
    },
    save: async (path, text, base): Promise<Saved> => {
      writes.push({ path, text, base })
      const file = at.get(path)
      if ((file?.hash ?? null) !== base) return { conflict: true }
      n += 1
      at.set(path, { text, hash: `h${n}` })
      return { hash: `h${n}` }
    },
    create: async () => null,
    rename: async () => null,
    remove: async () => null,
    search: async () => ({ matches: [], more: false }),
  }
  const change = (path: string, text: string) => {
    n += 1
    at.set(path, { text, hash: `h${n}` })
  }
  return { port, writes, change, drop: (path: string) => at.delete(path) }
}

const textOf = (drafts: ReturnType<typeof draftsOf>, path: string) => {
  const entry = drafts.get(path)
  return draftOf(entry)?.text ?? null
}

describe('a file’s draft', () => {
  test('opens, is typed into, and saves over the version opened', async () => {
    const d = disk({ 'a.ts': 'one' })
    const drafts = draftsOf(d.port)
    await drafts.open('a.ts')
    expect(textOf(drafts, 'a.ts')).toBe('one')
    drafts.type('a.ts', 'two')
    expect(drafts.dirty('a.ts')).toBe(true)
    await drafts.save('a.ts')
    expect(d.writes).toEqual([{ path: 'a.ts', text: 'two', base: 'h0' }])
    expect(drafts.dirty('a.ts')).toBe(false)
  })

  test('stays when its tab closes typed, and goes when it closes clean', async () => {
    const d = disk({ 'a.ts': 'one', 'b.ts': 'b' })
    const drafts = draftsOf(d.port)
    await drafts.open('a.ts')
    await drafts.open('b.ts')
    drafts.type('a.ts', 'mine')
    drafts.closed('a.ts')
    drafts.closed('b.ts')
    expect(textOf(drafts, 'a.ts')).toBe('mine')
    expect(drafts.get('b.ts')).toBeUndefined()
    // Opened again, the draft is what comes back, not the disk.
    await drafts.open('a.ts')
    expect(textOf(drafts, 'a.ts')).toBe('mine')
  })

  test('follows the disk while clean, and asks once typed', async () => {
    const d = disk({ 'a.ts': 'one' })
    const drafts = draftsOf(d.port)
    await drafts.open('a.ts')
    d.change('a.ts', 'theirs')
    await drafts.refresh()
    expect(textOf(drafts, 'a.ts')).toBe('theirs')
    drafts.type('a.ts', 'mine')
    d.change('a.ts', 'theirs again')
    await drafts.refresh()
    const entry = drafts.get('a.ts')
    expect(draftOf(entry)?.notice?.actions).toEqual(['reload', 'keep'])
    expect(textOf(drafts, 'a.ts')).toBe('mine')
    await drafts.answer('a.ts', 'keep')
    await drafts.save('a.ts')
    expect(d.writes.at(-1)).toEqual({ path: 'a.ts', text: 'mine', base: 'h2' })
  })

  test('a save over a disk that moved is refused and asked about', async () => {
    const d = disk({ 'a.ts': 'one' })
    const drafts = draftsOf(d.port)
    await drafts.open('a.ts')
    drafts.type('a.ts', 'mine')
    d.change('a.ts', 'theirs')
    await drafts.save('a.ts')
    const entry = drafts.get('a.ts')
    expect(draftOf(entry)?.notice?.words).toBe('This file changed on disk.')
    expect(textOf(drafts, 'a.ts')).toBe('mine')
  })

  test('a file that went keeps its text, to be saved again', async () => {
    const d = disk({ 'a.ts': 'one' })
    const drafts = draftsOf(d.port)
    await drafts.open('a.ts')
    drafts.type('a.ts', 'mine')
    d.drop('a.ts')
    await drafts.refresh()
    expect(drafts.dirty('a.ts')).toBe(true)
    await drafts.save('a.ts')
    expect(d.writes.at(-1)).toEqual({ path: 'a.ts', text: 'mine', base: null })
    expect(drafts.dirty('a.ts')).toBe(false)
  })

  test('a file renamed takes its draft along', async () => {
    const d = disk({ 'a.ts': 'one' })
    const drafts = draftsOf(d.port)
    await drafts.open('a.ts')
    drafts.type('a.ts', 'mine')
    drafts.moved('a.ts', 'b.ts')
    expect(textOf(drafts, 'b.ts')).toBe('mine')
    expect(drafts.get('a.ts')).toBeUndefined()
  })

  test('the same port gives the same drafts', () => {
    const d = disk({})
    expect(draftsOf(d.port)).toBe(draftsOf(d.port))
  })
})

describe('a file opened before', () => {
  test('is read whole again only once its own file changed, however often the project does', async () => {
    const d = disk({ 'a.ts': 'one' })
    let [whole, asked, modified] = [0, 0, 1]
    const port: FilesPort = {
      ...d.port,
      open: async (path) => {
        whole += 1
        const read = await d.port.open(path)
        return 'text' in read ? { ...read, stamp: { size: read.text.length, modified } } : read
      },
      stamp: async (path) => {
        asked += 1
        const read = await d.port.open(path)
        if (!('text' in read)) throw new Error('gone')
        return { size: read.text.length, modified }
      },
    }
    const drafts = draftsOf(port)
    await drafts.open('a.ts')
    drafts.type('a.ts', 'mine')
    for (let at = 0; at < 10; at += 1) await drafts.open('a.ts')
    expect([whole, asked]).toEqual([1, 10])
    d.change('a.ts', 'two')
    modified = 2
    await drafts.open('a.ts')
    expect(whole).toBe(2)
    expect(draftOf(drafts.get('a.ts'))?.notice?.words).toBe('This file changed on disk.')
    // Saved, the disk's file is the draft's own: read whole once more, then only asked about.
    await drafts.save('a.ts')
    modified = 3
    await drafts.open('a.ts')
    await drafts.open('a.ts')
    expect(whole).toBe(3)
    d.drop('a.ts')
    await drafts.open('a.ts')
    expect(draftOf(drafts.get('a.ts'))?.gone).toBe(true)
  })
})
