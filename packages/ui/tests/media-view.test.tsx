/**
 * A picture, a film or a sound in a tab, as a person sees it: drawn from its bytes by the
 * browser's own element with its controls; an svg as an image, never its markup in the page; a
 * file too large for the read, or gone, in one quiet line.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { Bytes, FilesPort } from '../src/files/files-port.ts'
import { MediaView } from '../src/files/media-view.tsx'
import { setMediaStream } from '../src/lib/media-stream.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => page.happyDOM.close())

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
})

const refused = async (): Promise<null> => null

function port(answer: Bytes | null): FilesPort {
  return {
    root: '/work',
    open: async () => ({ note: 'binary' }),
    save: async () => ({ why: 'no' }),
    create: refused,
    rename: refused,
    remove: refused,
    search: async () => ({ matches: [], more: false }),
    ...(answer === null ? {} : { bytes: async () => answer, download: async () => answer }),
  }
}

async function draw(path: string, answer: Bytes | null) {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () => root?.render(<MediaView files={port(answer)} path={path} changed={0} />))
  return node
}

const BYTES: Bytes = { data: new Uint8Array([1, 2, 3]) }

test('a picture is drawn from its bytes, named for its file', async () => {
  const node = await draw('art/logo.png', BYTES)
  const img = node.querySelector('img')
  expect(img?.getAttribute('src')?.startsWith('blob:')).toBe(true)
  expect(img?.alt).toBe('logo.png')
})

test('an svg is drawn as an image: none of its markup is in the page', async () => {
  const node = await draw('icon.svg', { data: new TextEncoder().encode('<svg><script/></svg>') })
  expect(node.querySelector('img')?.getAttribute('src')?.startsWith('blob:')).toBe(true)
  expect(node.querySelector('svg, script')).toBeNull()
})

test('a film and a sound play with the browser’s own controls', async () => {
  const film = await draw('clip.mp4', BYTES)
  expect(film.querySelector('video')?.hasAttribute('controls')).toBe(true)
  const sound = await draw('voice.mp3', BYTES)
  expect(sound.querySelector('audio')?.hasAttribute('controls')).toBe(true)
})

test('too large for the read shows centered fallback with Download; gone or no bytes stays quiet', async () => {
  const big = await draw('long.mp4', { tooLarge: 12 * 1024 * 1024 })
  expect(big.querySelector('.lx-file-fallback-note')?.textContent).toBe(
    'This file is too large to show here (12.0 MB).',
  )
  expect(big.querySelector('button')?.textContent).toBe('Download')
  expect((await draw('a.png', { gone: true })).textContent).toBe('This file is no longer there.')
  expect((await draw('a.png', null)).querySelector('img')).toBeNull()
})

test('a film goes on playing as the project changes, and is drawn anew once its own bytes do', async () => {
  let bytes = new Uint8Array([1, 2, 3])
  let reads = 0
  const files = {
    ...port(null),
    bytes: async (): Promise<Bytes> => ((reads += 1), { data: Uint8Array.from(bytes) }),
  }
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  const told = (changed: number) =>
    act(async () => root?.render(<MediaView files={files} path="clip.mp4" changed={changed} />))
  // The address without its place: the film stands at its first frame (`#t`).
  const film = () => node.querySelector('video')?.getAttribute('src')?.split('#')[0]
  await told(0)
  const first = film()
  expect(first?.startsWith('blob:')).toBe(true)
  await told(1)
  expect(reads).toBe(2)
  expect(film()).toBe(first)
  // The address still leads to the bytes: a player reads more of them as it goes.
  expect(await (await fetch(first ?? '')).bytes()).toEqual(bytes)
  bytes = new Uint8Array([1, 2, 4])
  await told(2)
  expect(film()?.startsWith('blob:')).toBe(true)
  expect(film()).not.toBe(first)
  // The one before is let go of: nothing keeps a film nobody sees.
  expect(await fetch(first ?? '').catch(() => 'gone')).toBe('gone')
})

test('a film plays from the device’s own address, asked for by parts and let go with its tab', async () => {
  const read: number[][] = []
  let stopped = 0
  let modified = 1
  setMediaStream(async (slice, type, size) => {
    await slice(5, 2)
    return { url: `http://127.0.0.1:9/${type}/${size}`, stop: () => (stopped += 1) }
  })
  const files: FilesPort = {
    ...port({ tooLarge: 9_000_000 }),
    slice: async (_path, offset, length) => {
      read.push([offset, length])
      return { data: new Uint8Array(length), size: 9_000_000, modified }
    },
  }
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  const show = (changed: number) =>
    act(async () => root?.render(<MediaView files={files} path="a.mp4" changed={changed} />))
  await show(0)
  const film = node.querySelector('video')
  expect(film?.getAttribute('src')).toBe('http://127.0.0.1:9/video/mp4/9000000#t=0.001')
  expect(read).toContainEqual([5, 2])
  // Another file of the project changed: the film plays on. This one did: it is opened anew.
  await show(1)
  expect(node.querySelector('video')).toBe(film)
  expect(stopped).toBe(0)
  modified = 2
  await show(2)
  expect(stopped).toBe(1)
  await act(async () => root?.unmount())
  root = null
  expect(stopped).toBe(2)
  setMediaStream(null)
})
