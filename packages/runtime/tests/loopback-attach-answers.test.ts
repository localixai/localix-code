/**
 * The page's answers to attaching: a picked file shows at once and goes into the draft as it
 * arrives, one after another, each with how much of it the computer has; one taken back never
 * becomes a chip; what could not go is said to the person; a closed chooser attaches nothing.
 */
import { expect, test } from 'bun:test'
import type { Attaching, HostMessage, ViewId } from '@localix-code/contracts'

import { standIn } from '../src/index.ts'
import type { PickedFile } from '../src/loopback/attach-answers.ts'
import { attachAnswers } from '../src/loopback/attach-answers.ts'
import { MAX_FILE_BYTES } from '../src/loopback/attach.ts'

const utf8 = (text: string) => new TextEncoder().encode(text)
/** Lets every promise already on its way settle. */
const settle = async () => {
  for (let turn = 0; turn < 50; turn += 1) await Promise.resolve()
}
const VIEW = 'machine' as ViewId
const quiet = () => undefined

const file = (name: string, bytes: Uint8Array): PickedFile => ({
  name,
  size: bytes.length,
  preview: null,
  read: () => Promise.resolve(bytes),
})

function answers(picked: readonly PickedFile[], write: () => Promise<unknown> = async () => ({})) {
  const posted: HostMessage[] = []
  const said: string[] = []
  const written: string[] = []
  let hear: (left: number) => void = quiet
  const made = attachAnswers({
    request: standIn((method, params) => {
      if (method !== '_ai.localix/files/write') return Promise.resolve({})
      written.push((params as { path: string }).path)
      return write()
    }),
    post: (message) => void posted.push(message),
    log: { debug: quiet, info: quiet, warn: quiet, error: quiet },
    pick: () => Promise.resolve(picked),
    said: (text) => void said.push(text),
    leaving: (heard) => {
      hear = heard
      return () => {
        hear = quiet
      }
    },
    stamp: () => 's1',
  })
  const lists = () =>
    posted.flatMap((message): (readonly Attaching[])[] =>
      'files' in message ? [message.files] : [],
    )
  const inserted = () => posted.filter((message) => 'parts' in message)
  return { made, posted, said, written, lists, inserted, left: (bytes: number) => hear(bytes) }
}

/** A write that ends when the test says so. */
function held() {
  let end: () => void = quiet
  const write = () =>
    new Promise((done) => {
      end = () => done({})
    })
  return { write, end: () => end() }
}

test('every picked file shows before any is read, and goes in order; one too large is said', async () => {
  const { made, said, written, lists, inserted } = answers([
    file('shot.png', new Uint8Array([137, 80, 78, 71])),
    file('notes.md', utf8('# hi')),
    { ...file('huge.bin', new Uint8Array(0)), size: MAX_FILE_BYTES + 1 },
  ])
  made.attach(VIEW, { type: 'attach' })
  await settle()
  expect(lists()[0]?.map(({ name, sent }) => [name, sent])).toEqual([
    ['shot.png', 0],
    ['notes.md', 0],
    ['huge.bin', 0],
  ])
  expect(lists().at(-1)).toEqual([])
  expect(written).toEqual(['localix-attachments/s1/notes.md'])
  expect(inserted()).toEqual([
    {
      type: 'insert',
      parts: [{ kind: 'image', mime: 'image/png', data: 'iVBORw==', name: 'shot.png' }],
      attached: 'a1',
    },
    {
      type: 'insert',
      parts: [
        {
          kind: 'ref',
          ref: { kind: 'file', path: '/tmp/localix-attachments/s1/notes.md', lines: null },
        },
      ],
      attached: 'a2',
    },
  ])
  expect(said).toEqual(["huge.bin wasn't attached: it is over 20 MB"])
})

test('its progress is what the computer has taken of it', async () => {
  const { write, end } = held()
  const { made, lists, left } = answers([file('a.txt', utf8('hello'))], write)
  made.attach(VIEW, { type: 'attach' })
  await settle()
  for (const bytes of [1000, 750, 749, 250]) left(bytes)
  // A step under a hundredth is not told.
  expect(lists().map((files) => files[0]?.sent)).toEqual([0, 0.25, 0.75])
  end()
  await settle()
  const [arrived, gone] = lists().slice(-2)
  expect(arrived?.[0]).toMatchObject({ sent: 1, path: '/tmp/localix-attachments/s1/a.txt' })
  expect(gone).toEqual([])
})

test('a file taken back on its way never becomes a chip, and nothing is said of it', async () => {
  const { write, end } = held()
  const { made, lists, inserted, said } = answers([file('a.txt', utf8('hello'))], write)
  made.attach(VIEW, { type: 'attach' })
  await settle()
  made['attach.cancel'](VIEW, { type: 'attach.cancel', id: 'a1' })
  expect(lists().at(-1)).toEqual([])
  end()
  await settle()
  expect(inserted()).toEqual([])
  expect(said).toEqual([])
})

test('a closed chooser attaches nothing and says nothing', async () => {
  const { made, posted, said } = answers([])
  made.attach(VIEW, { type: 'attach' })
  await settle()
  expect(posted).toEqual([])
  expect(said).toEqual([])
})

test('a dropped file comes as its bytes in base64', async () => {
  const { made, written, inserted } = answers([])
  made['attach.file'](VIEW, { type: 'attach.file', name: 'a.txt', data: btoa('hello') })
  await settle()
  expect(written).toEqual(['localix-attachments/s1/a.txt'])
  expect(inserted()).toHaveLength(1)
})
