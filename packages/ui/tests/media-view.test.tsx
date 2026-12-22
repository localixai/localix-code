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
  const film = () => node.querySelector('video')?.getAttribute('src')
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
