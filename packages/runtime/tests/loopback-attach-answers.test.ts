/**
 * The page's answers to attaching: the files picked go into the draft in order, through localixd
 * where they are not images; what could not go is said to the person; a file dropped comes as its
 * base64 bytes; a chooser closed attaches nothing.
 */
import { expect, test } from 'bun:test'
import type { HostMessage, ViewId } from '@localix-code/contracts'

import { standIn } from '../src/index.ts'
import type { PickedFile } from '../src/loopback/attach-answers.ts'
import { attachAnswers } from '../src/loopback/attach-answers.ts'
import { MAX_FILE_BYTES } from '../src/loopback/attach.ts'

const utf8 = (text: string) => new TextEncoder().encode(text)
const settle = () => new Promise((done) => setTimeout(done, 0))
const VIEW = 'machine' as ViewId

function answers(picked: readonly PickedFile[]) {
  const posted: HostMessage[] = []
  const said: string[] = []
  const written: string[] = []
  const made = attachAnswers({
    request: standIn((method, params) => {
      if (method === '_ai.localix/files/write') written.push((params as { path: string }).path)
      return Promise.resolve({})
    }),
    post: (message) => void posted.push(message),
    log: {
      debug: () => undefined,
      info: () => undefined,
      warn: () => undefined,
      error: () => undefined,
    },
    pick: () => Promise.resolve(picked),
    said: (text) => void said.push(text),
    stamp: () => 's1',
  })
  return { made, posted, said, written }
}

test('picked files go into the draft in order; one too large is said with why', async () => {
  const png = new Uint8Array([137, 80, 78, 71])
  const { made, posted, said, written } = answers([
    { name: 'shot.png', bytes: png },
    { name: 'notes.md', bytes: utf8('# hi') },
    { name: 'huge.bin', bytes: new Uint8Array(MAX_FILE_BYTES + 1) },
  ])
  made.attach(VIEW, { type: 'attach' })
  await settle()
  await settle()
  expect(written).toEqual(['localix-attachments/s1/notes.md'])
  expect(posted).toEqual([
    {
      type: 'insert',
      parts: [
        { kind: 'image', mime: 'image/png', data: 'iVBORw==', name: 'shot.png' },
        {
          kind: 'ref',
          ref: { kind: 'file', path: '/tmp/localix-attachments/s1/notes.md', lines: null },
        },
      ],
    },
  ])
  expect(said).toEqual(["huge.bin wasn't attached: it is over 20 MB"])
})

test('a closed chooser attaches nothing and says nothing', async () => {
  const { made, posted, said } = answers([])
  made.attach(VIEW, { type: 'attach' })
  await settle()
  expect(posted).toEqual([])
  expect(said).toEqual([])
})

test('a dropped file comes as its bytes in base64', async () => {
  const { made, posted } = answers([])
  made['attach.file'](VIEW, { type: 'attach.file', name: 'a.txt', data: btoa('hello') })
  await settle()
  await settle()
  expect(posted).toEqual([
    {
      type: 'insert',
      parts: [
        {
          kind: 'ref',
          ref: { kind: 'file', path: '/tmp/localix-attachments/s1/a.txt', lines: null },
        },
      ],
    },
  ])
})
