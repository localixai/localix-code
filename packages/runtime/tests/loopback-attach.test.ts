/**
 * Attaching a device's files: an image small enough goes in the prompt as an image; a text file is
 * written through localixd into its own folder of attachments and attached by that path, any other
 * file as its bytes; a file that cannot go is named with why, and never takes the others with it;
 * a name never leaves its folder.
 */
import { describe, expect, test } from 'bun:test'
import { standIn } from '../src/index.ts'

import type { AttachDeps } from '../src/loopback/attach.ts'
import {
  ATTACH_FOLDER,
  ATTACH_ROOT,
  MAX_FILE_BYTES,
  MAX_IMAGE_BYTES,
  OLD_DAEMON,
  base64Of,
  bytesOf,
  imageMime,
  missedText,
  partOf,
  partsOf,
  safeName,
  textOf,
} from '../src/loopback/attach.ts'

function deps() {
  const calls: { readonly method: string; readonly params: unknown }[] = []
  const warned: string[] = []
  const given: AttachDeps = {
    request: standIn((method, params) => {
      calls.push({ method, params })
      return Promise.resolve({})
    }),
    log: {
      debug: () => undefined,
      info: () => undefined,
      warn: (text) => void warned.push(text),
      error: () => undefined,
    },
    stamp: () => 's1',
  }
  return { given, calls, warned }
}

const utf8 = (text: string) => new TextEncoder().encode(text)

describe('attach helpers', () => {
  test('an image by its extension, case aside; nothing else is one', () => {
    expect(imageMime('a.PNG')).toBe('image/png')
    expect(imageMime('b.jpeg')).toBe('image/jpeg')
    expect(imageMime('notes.txt')).toBeNull()
    expect(imageMime('png')).toBeNull()
  })

  test('a name is one segment, never hidden or empty', () => {
    expect(safeName('../../etc/passwd')).toBe('_.._etc_passwd')
    expect(safeName('.env')).toBe('env')
    expect(safeName('')).toBe('attachment')
    expect(safeName('a\\b')).toBe('a_b')
  })

  test('base64 goes both ways, also past one chunk', () => {
    const bytes = new Uint8Array(70_000).map((_, at) => at % 251)
    expect(bytesOf(base64Of(bytes))).toEqual(bytes)
  })

  test('text is UTF-8 with no NUL', () => {
    expect(textOf(utf8('привет\n'))).toBe('привет\n')
    expect(textOf(new Uint8Array([0x61, 0, 0x62]))).toBeNull()
    expect(textOf(new Uint8Array([0xff, 0xfe, 0xfd]))).toBeNull()
  })
})

describe('partOf', () => {
  test('a small image is an image part and writes nothing', async () => {
    const { given, calls } = deps()
    const part = await partOf(given, 'shot.png', new Uint8Array([1, 2, 3]))
    expect(part).toEqual({ kind: 'image', mime: 'image/png', data: 'AQID', name: 'shot.png' })
    expect(calls).toEqual([])
  })

  test('a text file is written into its own folder and attached by that path', async () => {
    const { given, calls } = deps()
    const part = await partOf(given, 'notes.md', utf8('# hi\n'))
    const folder = `${ATTACH_FOLDER}/s1`
    expect(calls).toEqual([
      { method: '_ai.localix/files/mkdir', params: { root: ATTACH_ROOT, path: folder } },
      {
        method: '_ai.localix/files/write',
        params: { root: ATTACH_ROOT, path: `${folder}/notes.md`, text: '# hi\n', base: null },
      },
    ])
    expect(part).toEqual({
      kind: 'ref',
      ref: { kind: 'file', path: `${ATTACH_ROOT}/${folder}/notes.md`, lines: null },
    })
  })

  test('a binary file is written as its bytes and attached by its path', async () => {
    const { given, calls } = deps()
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0, 0xff])
    const part = await partOf(given, 'doc.pdf', pdf)
    expect(calls[1]).toEqual({
      method: '_ai.localix/files/write',
      params: {
        root: ATTACH_ROOT,
        path: `${ATTACH_FOLDER}/s1/doc.pdf`,
        data: base64Of(pdf),
        base: null,
      },
    })
    expect(part).toEqual({
      kind: 'ref',
      ref: { kind: 'file', path: `${ATTACH_ROOT}/${ATTACH_FOLDER}/s1/doc.pdf`, lines: null },
    })
  })

  test('an image too large for the prompt goes as a file', async () => {
    const { given, calls } = deps()
    const part = await partOf(given, 'huge.png', new Uint8Array(MAX_IMAGE_BYTES + 1))
    expect(calls).toHaveLength(2)
    expect(part).toMatchObject({ kind: 'ref', ref: { kind: 'file' } })
  })

  test('a file too large for one message is refused with why, and nothing is written', async () => {
    const { given, calls } = deps()
    const refused = await partOf(given, 'big.zip', new Uint8Array(MAX_FILE_BYTES + 1)).then(
      () => null,
      (error: unknown) => (error instanceof Error ? error.message : null),
    )
    expect(refused).toBe('it is over 20 MB')
    expect(calls).toEqual([])
  })
})

describe('partsOf', () => {
  test('of several files, those that can go go, in order, and the rest are named with why', async () => {
    const { given } = deps()
    const { parts, missed } = await partsOf(given, [
      { name: 'big.zip', bytes: new Uint8Array(MAX_FILE_BYTES + 1) },
      { name: 'b.gif', bytes: new Uint8Array([7]) },
    ])
    expect(parts).toEqual([{ kind: 'image', mime: 'image/gif', data: 'Bw==', name: 'b.gif' }])
    expect(missed).toEqual([{ name: 'big.zip', why: 'it is over 20 MB' }])
  })

  test('a localixd that writes text alone refuses a PDF, and says so; the image still goes', async () => {
    const { given } = deps()
    const refusing: AttachDeps = {
      ...given,
      request: standIn((method, params) =>
        method === '_ai.localix/files/write' && typeof field(params, 'data') === 'string'
          ? Promise.reject(Object.assign(new Error('invalid params'), { code: -32602 }))
          : given.request(method as '_ai.localix/files/write', params as never),
      ),
    }
    const { parts, missed } = await partsOf(refusing, [
      { name: 'brief.pdf', bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0, 1]) },
      { name: 'b.gif', bytes: new Uint8Array([7]) },
    ])
    expect(parts).toHaveLength(1)
    expect(missed).toEqual([{ name: 'brief.pdf', why: OLD_DAEMON }])
  })

  test('any other failure is told by its own message', async () => {
    const { given } = deps()
    const failing: AttachDeps = { ...given, request: () => Promise.reject(new Error('disk full')) }
    const { parts, missed } = await partsOf(failing, [{ name: 'a.txt', bytes: utf8('hi') }])
    expect(parts).toEqual([])
    expect(missed).toEqual([{ name: 'a.txt', why: 'disk full' }])
  })
})

describe('missedText', () => {
  test('one file, several files', () => {
    expect(missedText([{ name: 'a.pdf', why: 'it is over 20 MB' }])).toBe(
      "a.pdf wasn't attached: it is over 20 MB",
    )
    expect(
      missedText([
        { name: 'a.pdf', why: 'x' },
        { name: 'b.zip', why: 'y' },
      ]),
    ).toBe("a.pdf and b.zip weren't attached: x; y")
  })
})

const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined
