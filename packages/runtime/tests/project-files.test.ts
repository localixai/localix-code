/**
 * A project's files through localixd, as an editor and a tree need them: a file opened with its
 * hash (or gone, or why it has no text); a save against that hash, refused as a conflict when the
 * disk moved; a new file and folder, a rename, a delete to the trash, a search by name; each
 * refusal worded for the person.
 */
import { RpcError } from '@localix-ai/localixd-sdk'
import { describe, expect, test } from 'bun:test'

import { standIn } from '../src/daemon-files.ts'
import { filesOf } from '../src/project-files.ts'

const ROOT = '/work/shop'
const at = (size: number) => ({ size, modified: 0 })

const refusal =
  (code: number, kind: string, message = kind) =>
  () => {
    throw new RpcError(code, message, { kind, path: 'a.ts' })
  }

function daemon(answers: Record<string, (params: Record<string, unknown>) => unknown>) {
  const asked: [string, unknown][] = []
  const request = standIn(async (method, params) => {
    asked.push([method, params])
    const answer = answers[method.replace('_ai.localix/files/', '')]
    if (answer === undefined) return {}
    return answer(params as Record<string, unknown>)
  })
  return { files: filesOf(request, ROOT), asked }
}

describe('a project’s files through localixd', () => {
  test('opens a file with its hash', async () => {
    const { files, asked } = daemon({
      read: () => ({
        text: 'one\n',
        hash: 'h1',
        size: 4,
        modified: 0,
        binary: false,
        tooLarge: false,
      }),
    })
    expect(await files.open('src/a.ts')).toEqual({ text: 'one\n', hash: 'h1', stamp: at(4) })
    expect(asked).toEqual([['_ai.localix/files/read', { root: ROOT, path: 'src/a.ts' }]])
  })

  test('a file that is not there is gone; one with no text says why', async () => {
    expect(await daemon({ read: refusal(-32002, 'missing') }).files.open('a.ts')).toEqual({
      gone: true,
    })
    const binary = daemon({ read: () => ({ hash: 'h', size: 9, binary: true, tooLarge: false }) })
    expect(await binary.files.open('a.png')).toEqual({ note: 'This file has no text to show.' })
    const large = daemon({ read: () => ({ hash: 'h', size: 9, binary: false, tooLarge: true }) })
    expect(await large.files.open('a.log')).toEqual({
      note: 'This file is too large to show here.',
    })
  })

  test('saves against the hash it was based on and answers the new one', async () => {
    const { files, asked } = daemon({ write: () => ({ hash: 'h2', size: 4 }) })
    expect(await files.save('a.ts', 'two\n', 'h1')).toEqual({ hash: 'h2' })
    expect(asked[0]).toEqual([
      '_ai.localix/files/write',
      { root: ROOT, path: 'a.ts', text: 'two\n', base: 'h1' },
    ])
  })

  test('a save the disk moved under is a conflict; any other refusal says why', async () => {
    expect(
      await daemon({ write: refusal(-32010, 'conflict') }).files.save('a.ts', 'x', 'h1'),
    ).toEqual({
      conflict: true,
    })
    const full = daemon({ write: refusal(-32603, 'io', 'no space left on device') })
    expect(await full.files.save('a.ts', 'x', 'h1')).toEqual({ why: 'no space left on device' })
  })

  test('makes, renames and deletes to the trash, each answered with why it was refused', async () => {
    const { files, asked } = daemon({ mkdir: refusal(-32602, 'exists') })
    expect(await files.create('src/b.ts', 'file')).toBeNull()
    expect(await files.create('src/lib', 'folder')).toBe('Something is already there.')
    expect(await files.rename('src/b.ts', 'src/c.ts')).toBeNull()
    expect(await files.remove('src/c.ts')).toBeNull()
    expect(asked).toEqual([
      ['_ai.localix/files/write', { root: ROOT, path: 'src/b.ts', text: '', base: null }],
      ['_ai.localix/files/mkdir', { root: ROOT, path: 'src/lib' }],
      ['_ai.localix/files/rename', { root: ROOT, from: 'src/b.ts', to: 'src/c.ts' }],
      ['_ai.localix/files/delete', { root: ROOT, path: 'src/c.ts', recursive: true, trash: true }],
    ])
  })

  test('a new file is not written over one already there', async () => {
    const { files } = daemon({ write: refusal(-32010, 'conflict') })
    expect(await files.create('a.ts', 'file')).toBe('Something is already there.')
  })

  test('searches by name, files and folders, saying when there were more', async () => {
    const { files } = daemon({
      search: () => ({
        matches: [
          { path: 'src/cart.ts', kind: 'file' },
          { path: 'src', kind: 'dir' },
          { path: 'odd', kind: 'socket' },
        ],
        truncated: true,
      }),
    })
    expect(await files.search('cart')).toEqual({
      matches: [
        { path: 'src/cart.ts', folder: false },
        { path: 'src', folder: true },
      ],
      more: true,
    })
  })
})

const read = (over: Record<string, unknown>) => () => ({
  hash: 'h',
  size: 3,
  modified: 0,
  binary: true,
  tooLarge: false,
  ...over,
})

describe('a file’s bytes, for a picture, a film or a sound drawn in a tab', () => {
  test('asks for the bytes and gives them decoded', async () => {
    const { files, asked } = daemon({ read: read({ data: btoa('\u0001\u0002\u0003') }) })
    expect(await files.bytes('a.png')).toEqual({ data: new Uint8Array([1, 2, 3]), stamp: at(3) })
    expect(asked).toEqual([['_ai.localix/files/read', { root: ROOT, path: 'a.png', bytes: true }]])
  })

  test('past the read’s limit, says the size and sends nothing', async () => {
    const { files } = daemon({ read: read({ size: 9_000_000, tooLarge: true }) })
    expect(await files.bytes('film.mp4')).toEqual({ tooLarge: 9_000_000 })
  })

  test('a file gone, or a refusal, in the person’s words', async () => {
    expect(await daemon({ read: refusal(-32602, 'missing') }).files.bytes('a.png')).toEqual({
      gone: true,
    })
    expect(await daemon({ read: refusal(-32602, 'outside') }).files.bytes('a.png')).toEqual({
      note: 'This file could not be read: That place is outside the project.',
    })
  })

  test('opens, reads bytes of, and saves absolute paths outside the project root', async () => {
    const { files, asked } = daemon({
      read: ({ bytes }) =>
        bytes
          ? {
              data: btoa('\u0001\u0002'),
              hash: 'hb',
              size: 2,
              modified: 0,
              binary: true,
              tooLarge: false,
            }
          : {
              text: 'external\n',
              hash: 'he1',
              size: 9,
              modified: 0,
              binary: false,
              tooLarge: false,
            },
      write: () => ({ hash: 'he2', size: 10 }),
    })
    expect(await files.open('/etc/hosts')).toMatchObject({ text: 'external\n', hash: 'he1' })
    expect(await files.bytes('/tmp/shot.png')).toMatchObject({ data: new Uint8Array([1, 2]) })
    expect(await files.save('/Users/ana/notes.md', 'updated\n', 'he1')).toEqual({ hash: 'he2' })
    expect(asked).toEqual([
      ['_ai.localix/files/read', { root: '/etc', path: 'hosts' }],
      ['_ai.localix/files/read', { root: '/tmp', path: 'shot.png', bytes: true }],
      [
        '_ai.localix/files/write',
        { root: '/Users/ana', path: 'notes.md', text: 'updated\n', base: 'he1' },
      ],
    ])
  })
})

describe('downloading files in one call or slices', () => {
  test('downloads small files in one call and streams larger files in slices', async () => {
    const small = daemon({ read: read({ data: btoa('hello'), size: 5 }) })
    expect(await small.files.download('a.txt')).toEqual({
      data: new TextEncoder().encode('hello'),
    })

    const total = 5_000_000
    const payload = new Uint8Array(total)
    payload[0] = 0x50
    payload[2 * 1024 * 1024] = 0x4b
    payload[total - 1] = 0x7f
    const sliced = daemon({
      read: ({ offset, length }) => {
        if (offset === undefined) {
          return { size: total, modified: 42, binary: true, tooLarge: true }
        }
        const start = offset as number
        const end = Math.min(total, start + (length as number))
        const slice = payload.subarray(start, end)
        let bin = ''
        for (let i = 0; i < slice.length; i += 0x8000) {
          bin += String.fromCharCode(...slice.subarray(i, i + 0x8000))
        }
        return { size: total, modified: 42, binary: true, tooLarge: false, data: btoa(bin) }
      },
    })
    const got = await sliced.files.download('build/app.apk')
    expect('data' in got).toBe(true)
    if ('data' in got) {
      expect(got.data.length).toBe(total)
      expect(got.data[0]).toBe(0x50)
      expect(got.data[2 * 1024 * 1024]).toBe(0x4b)
      expect(got.data[total - 1]).toBe(0x7f)
    }
    expect(sliced.asked.length).toBe(4)

    const changed = daemon({
      read: ({ offset }) =>
        offset === undefined
          ? { size: total, modified: 42, binary: true, tooLarge: true }
          : { size: total, modified: 99, binary: true, tooLarge: false, data: btoa('x') },
    })
    expect(await changed.files.download('changing.bin')).toEqual({
      note: 'This file changed while downloading. Try again.',
    })

    const huge = daemon({
      read: read({ size: 200 * 1024 * 1024, tooLarge: true }),
    })
    expect(await huge.files.download('huge.iso')).toEqual({ tooLarge: 200 * 1024 * 1024 })
  })
})

test('streams slices directly into a native sink without buffering and aborts on change', async () => {
  const events: string[] = []
  const progress: [number, number][] = []
  const total = 5_000_000
  const streamed = daemon({
    read: ({ offset, length }) => {
      if (offset === undefined) {
        return { size: total, modified: 7, binary: true, tooLarge: true }
      }
      const start = Number(offset)
      const count = Math.min(total - start, Number(length))
      return {
        size: total,
        modified: 7,
        binary: true,
        tooLarge: false,
        data: `chunk-${start}-${count}`,
      }
    },
  })
  const result = await streamed.files.download('out/app.apk', {
    onProgress: (done, size) => progress.push([done, size]),
    sink: {
      begin: async (size) => {
        events.push(`begin:${size}`)
      },
      write: async (chunk) => {
        events.push(`write:${chunk}`)
      },
      finish: async () => {
        events.push('finish')
      },
      abort: async () => {
        events.push('abort')
      },
    },
  })
  expect(result).toEqual({ streamed: total })
  expect(events).toEqual([
    `begin:${total}`,
    'write:chunk-0-2097152',
    'write:chunk-2097152-2097152',
    'write:chunk-4194304-805696',
    'finish',
  ])
  expect(progress.at(-1)).toEqual([total, total])

  let aborted = false
  const changed = daemon({
    read: ({ offset }) =>
      offset === undefined
        ? { size: total, modified: 7, binary: true, tooLarge: true }
        : { size: total, modified: 8, binary: true, tooLarge: false, data: 'x' },
  })
  const failed = await changed.files.download('out/app.apk', {
    sink: {
      begin: async () => undefined,
      write: async () => undefined,
      finish: async () => undefined,
      abort: async () => {
        aborted = true
      },
    },
  })
  expect(failed).toEqual({ note: 'This file changed while downloading. Try again.' })
  expect(aborted).toBe(true)
})

test('a native sink that fails on a small file is aborted once it began, and only then', async () => {
  const whole = { size: 2, modified: 1, binary: false, tooLarge: false, data: btoa('hi') }
  const heard = async (fails: 'begin' | 'write' | 'finish') => {
    const { files } = daemon({ read: () => whole })
    const events: string[] = []
    const on = (name: string) => async () => {
      events.push(name)
      if (name === fails) throw new Error('the disk is full')
    }
    const [begin, write] = [on('begin'), on('write')]
    const sink = { begin, write, finish: on('finish'), abort: on('abort') }
    expect(await files.download('a.txt', { sink })).toEqual({
      note: 'This file could not be read: the disk is full',
    })
    return events
  }
  expect(await heard('begin')).toEqual(['begin'])
  expect(await heard('write')).toEqual(['begin', 'write', 'abort'])
  expect(await heard('finish')).toEqual(['begin', 'write', 'finish', 'abort'])
})
