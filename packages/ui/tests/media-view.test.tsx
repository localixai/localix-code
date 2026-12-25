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
import type { Playing } from '../src/lib/media-stream.ts'
import { setMediaStream } from '../src/lib/media-stream.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => page.happyDOM.close())

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  setMediaStream(null)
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

test('a picture is read whole again only once its own file changed', async () => {
  let [whole, asked, modified] = [0, 0, 1]
  let bytes = new Uint8Array([1, 2, 3])
  const files: FilesPort = {
    ...port(null),
    bytes: async () => {
      whole += 1
      return { data: Uint8Array.from(bytes), stamp: { size: bytes.length, modified } }
    },
    stamp: async () => {
      asked += 1
      return { size: bytes.length, modified }
    },
  }
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  const told = (changed: number) =>
    act(async () => root?.render(<MediaView files={files} path="a.png" changed={changed} />))
  const picture = () => node.querySelector('img')?.getAttribute('src')
  await told(0)
  const [first, before] = [picture(), asked]
  for (let change = 1; change <= 10; change += 1) await told(change)
  expect([whole, asked - before]).toEqual([1, 10])
  // Written again as it was: read once to know, then asked about by its new time.
  modified = 2
  await told(11)
  await told(12)
  expect(whole).toBe(2)
  expect(picture()).toBe(first)
  bytes = new Uint8Array([1, 2, 4])
  modified = 3
  await told(13)
  expect(picture()).not.toBe(first)
})

test('a picture changed in a burst is drawn anew, its reads slower than the changes', async () => {
  let bytes = new Uint8Array([1, 2, 3])
  let modified = 1
  let held: (() => void)[] | null = null
  const files: FilesPort = {
    ...port(null),
    bytes: async () => {
      const read = { data: Uint8Array.from(bytes), stamp: { size: bytes.length, modified } }
      await new Promise<void>((done) => (held === null ? done() : held.push(done)))
      return read
    },
    stamp: async () => ({ size: bytes.length, modified }),
  }
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  const told = (changed: number) =>
    act(async () => root?.render(<MediaView files={files} path="a.png" changed={changed} />))
  const picture = () => node.querySelector('img')?.getAttribute('src')
  await told(0)
  const first = picture()
  bytes = new Uint8Array([1, 2, 4])
  modified = 2
  const reads: (() => void)[] = []
  held = reads
  await told(1)
  await told(2)
  // The first change's read ends after the second change took its place.
  await act(async () => reads.shift()?.())
  held = null
  await told(3)
  await act(async () => reads.forEach((done) => done()))
  expect(picture()?.startsWith('blob:')).toBe(true)
  expect(picture()).not.toBe(first)
})

/** A film's files: of `size`, changed at `modified`, each part read as `serve` has it. */
const filmFiles = (at: { size: number; modified: number }, read: FilesPort['read']): FilesPort => ({
  ...port({ tooLarge: at.size }),
  stamp: async () => ({ ...at }),
  ...(read === undefined ? {} : { read }),
})

/** The view of `files`' film, told `changed`. */
function filmView(files: FilesPort) {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  const show = (changed: number) =>
    act(async () => root?.render(<MediaView files={files} path="a.mp4" changed={changed} />))
  const film = () => {
    const video = node.querySelector('video')
    if (video === null) throw new Error('no film')
    return video
  }
  return { node, show, film }
}

const never: FilesPort['read'] = () => ({ took: () => {}, reach: () => 0, close: () => {} })

/** A way that opens each film at a new address, and what it was told. */
function way() {
  const at = { opened: 0, stopped: 0, given: true, told: [] as Playing[] }
  setMediaStream(async (_read, type) => {
    at.opened += 1
    return {
      url: `http://127.0.0.1:9/${type}/${at.opened}`,
      stamp: { size: 9_000_000, modified: 1 },
      told: (now) => at.told.push(now),
      given: () => at.given,
      stop: () => (at.stopped += 1),
    }
  })
  return at
}

const event = (name: string) => new page.Event(name) as unknown as Event

const fails = (video: HTMLVideoElement, code: number) => {
  Object.defineProperty(video, 'error', { value: { code }, configurable: true })
  return act(async () => video.dispatchEvent(event('error')))
}

test('a film plays from the device’s own address, told how its player stands, let go with its tab', async () => {
  const stream = way()
  const now = { size: 9_000_000, modified: 1 }
  const { show, film } = filmView(filmFiles(now, never))
  await show(0)
  const video = film()
  expect(video.getAttribute('src')).toBe('http://127.0.0.1:9/video/mp4/1#t=0.001')
  // Its own menu gives nobody the address: neither a download nor another screen.
  expect(video.getAttribute('controlslist')).toBe('nodownload noremoteplayback')
  expect(video.getAttribute('x-webkit-airplay')).toBe('deny')
  Object.defineProperty(video, 'duration', { value: 240, configurable: true })
  video.dispatchEvent(event('timeupdate'))
  expect(stream.told.at(-1)).toMatchObject({ at: 0, of: 240, played: false, seeks: false })
  // Another file of the project changed: the film plays on. This one did: it is opened anew.
  await show(1)
  expect([film() === video, stream.stopped]).toEqual([true, 0])
  now.modified = 2
  await show(2)
  expect(stream.stopped).toBe(1)
  await act(async () => root?.unmount())
  root = null
  expect(stream.stopped).toBe(2)
})

test('a film cut under its player goes on in the same element and place; cut again, it says so', async () => {
  const stream = way()
  const { node, show, film } = filmView(filmFiles({ size: 9_000_000, modified: 1 }, never))
  await show(0)
  const video = film()
  video.currentTime = 42
  await fails(video, 2)
  expect(film()).toBe(video)
  expect(video.getAttribute('src')).toBe('http://127.0.0.1:9/video/mp4/2#t=42')
  // A frame was shown between: this is another trouble, not the same one.
  await act(async () => video.dispatchEvent(event('loadeddata')))
  await fails(video, 2)
  expect(stream.opened).toBe(3)
  await fails(video, 2)
  expect(stream.opened).toBe(3)
  expect(node.textContent).toContain('This film cannot be played here.')
})

test('a film its player cannot read is not opened again, unless it was given nothing', async () => {
  const stream = way()
  const one = filmView(filmFiles({ size: 9_000_000, modified: 1 }, never))
  await one.show(0)
  stream.given = false
  await fails(one.film(), 4)
  expect(stream.opened).toBe(2)
  await act(async () => one.film().dispatchEvent(event('loadeddata')))
  stream.given = true
  await fails(one.film(), 4)
  expect(stream.opened).toBe(2)
  expect(one.node.textContent).toContain('This film cannot be played here.')
})

test('a film in a page nobody looks at is opened again once it is looked at', async () => {
  const stream = way()
  const { show, film } = filmView(filmFiles({ size: 9_000_000, modified: 1 }, never))
  await show(0)
  Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
  await fails(film(), 2)
  expect(stream.opened).toBe(1)
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  await act(async () => document.dispatchEvent(event('visibilitychange')))
  expect(stream.opened).toBe(2)
})

test('with no way to play it as it comes, a film is read whole by parts, going on where it was cut', async () => {
  const spans: number[] = []
  const bytes = Uint8Array.from({ length: 10 }, (_, at) => at)
  const read: FilesPort['read'] = (_path, { from }, heard) => {
    spans.push(from)
    queueMicrotask(() => {
      heard.opened({ size: 10, modified: 1 })
      heard.bytes(bytes.slice(from, from === 0 ? 4 : 10))
      heard.ended(from === 0 ? { cut: true } : { whole: true })
    })
    return { took: () => {}, reach: () => 0, close: () => {} }
  }
  const { show, film } = filmView(filmFiles({ size: 10, modified: 1 }, read))
  await show(0)
  expect(spans).toEqual([0, 4])
  const url = film().getAttribute('src')?.split('#')[0] ?? ''
  expect(await (await fetch(url)).bytes()).toEqual(bytes)
})

test('past what a page can hold, a film with no other way says how large it is', async () => {
  let closed = 0
  const size = 200 * 1024 * 1024
  const read: FilesPort['read'] = (_path, _span, heard) => {
    queueMicrotask(() => heard.opened({ size, modified: 1 }))
    return { took: () => {}, reach: () => 0, close: () => (closed += 1) }
  }
  const { node, show } = filmView(filmFiles({ size, modified: 1 }, read))
  await show(0)
  expect(node.textContent).toContain('This file is too large to show here (200.0 MB).')
  expect(closed).toBe(1)
})
