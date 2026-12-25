/**
 * A film in a browser (TERM-174): the service worker as it is shipped, run on a stand-in of its
 * place, hands each ask of the player to the page whose player it is and the bytes back as they are
 * taken; a cancelled ask ends in the page; a name that is nobody's, another site's address and every
 * other request are not its own. The page asks for the worker with its first film, waits for it as
 * long as a film has no other way, and lets go of it with the last one. The policy lets this one run.
 */
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'

import type { Workers } from '../src/host/film/worker-door.ts'
import { letWorkerGo, workerDoor } from '../src/host/film/worker-door.ts'
import { Shelf } from '../src/host/film/shelf.ts'
import { filmComputer } from './support/film-computer.ts'

const PLACE = 'https://code.example'
const SIZE = 3_000_000
const script = readFileSync(join(import.meta.dir, '../preview/public/film-worker.js'), 'utf8')
const nginx = readFileSync(join(import.meta.dir, '../nginx.conf'), 'utf8')

type Hear = (event: never) => void

/** The browser between the page and the worker: the shipped script, its place, and one page. */
function browser({ controls = true } = {}) {
  const page = new Map<string, Set<Hear>>()
  const worker = new Map<string, Hear>()
  const log: string[] = []
  const on = (name: string) => page.get(name) ?? page.set(name, new Set()).get(name)
  const client = {
    postMessage: (data: unknown, ports: MessagePort[]) => {
      for (const heard of on('message') ?? []) heard({ data, ports } as never)
    },
  }
  const self = {
    addEventListener: (name: string, heard: Hear) => worker.set(name, heard),
    skipWaiting: () => undefined,
    clients: { claim: () => undefined, get: async (id: string) => (id === 'page' ? client : null) },
    location: { origin: PLACE },
  }
  runInNewContext(script, { self, URL, Response, Headers, ReadableStream, MessageChannel, Error })
  const held = { shared: 0 }
  const waiting: (() => void)[] = []
  const container = {
    controller: null as { scriptURL: string } | null,
    addEventListener: (name: string, heard: Hear) => void on(name)?.add(heard),
    register: async (url: string) => {
      log.push('register')
      const take = () => {
        container.controller = { scriptURL: url }
        for (const heard of on('controllerchange') ?? []) heard({} as never)
      }
      if (controls) queueMicrotask(take)
      else waiting.push(take)
    },
    getRegistration: async () => ({ unregister: async () => void log.push('unregister') }),
  }
  const locks = {
    request: async (_name: string, how: { mode?: string }, run: (lock: unknown) => unknown) => {
      if (how.mode !== 'shared') return run(held.shared === 0 ? {} : null)
      held.shared += 1
      await run({})
      held.shared -= 1
      return undefined
    },
  }
  const fetched = (url: string, from = 'page', range: string | null = null) => {
    let answer: Promise<Response> | null = null
    const headers = new Headers(range === null ? {} : { range })
    worker.get('fetch')?.({
      request: { url, method: 'GET', headers },
      clientId: from,
      respondWith: (given: Promise<Response>) => (answer = given),
    } as never)
    return answer as Promise<Response> | null
  }
  const workers = {
    container,
    locks,
    script: 'film-worker.js?v=1',
    base: `${PLACE}/`,
  } as unknown as Workers
  return { workers, fetched, log, waiting, shared: () => held.shared }
}

const never = () => undefined
/** Lets what messages and promises are on their way arrive, until `seen`. */
const until = async (seen: () => boolean) => {
  for (let turns = 0; turns < 500 && !seen(); turns += 1)
    await new Promise((done) => setTimeout(done, 0))
}

async function opened(at: ReturnType<typeof browser>, size = SIZE, within?: number) {
  const computer = filmComputer(size)
  const door = workerDoor(at.workers, new Shelf(), within)
  const coming = door(computer.read, 'video/mp4', never)
  await computer.run()
  return { computer, coming }
}

test('a player’s range is answered by the page whose player it is, its bytes as they are taken', async () => {
  const at = browser()
  const { computer, coming } = await opened(at)
  const film = await coming
  expect(film?.url).toMatch(/^https:\/\/code\.example\/film\/[0-9a-f]{48}$/)
  // Before the worker the film brings little: it may be read whole after all.
  expect(computer.said.reads[0]?.first).toBe(64 * 1024)
  const answer = await at.fetched(film?.url ?? '', 'page', 'bytes=2900000-')
  expect(answer?.status).toBe(206)
  expect(answer?.headers.get('Content-Range')).toBe('bytes 2900000-2999999/3000000')
  expect(answer?.headers.get('Content-Length')).toBe('100000')
  expect(answer?.headers.get('Cache-Control')).toBe('no-store')
  let over = false
  const [bytes] = await Promise.all([
    answer?.bytes().finally(() => (over = true)),
    until(() => (void computer.run(), over)),
  ])
  expect(bytes?.length).toBe(100_000)
  film?.stop()
})

test('a player that lets its ask go ends it in the page; a closed film is nobody’s', async () => {
  const at = browser()
  const { computer, coming } = await opened(at)
  const film = await coming
  const reader = (await at.fetched(film?.url ?? '', 'page', 'bytes=0-'))?.body?.getReader()
  expect((await reader?.read())?.value?.length).toBeGreaterThan(0)
  await reader?.cancel()
  await until(() => computer.live().length === 0)
  await computer.run()
  const { bytes } = computer.said
  expect(bytes).toBeLessThan(700_000)
  film?.stop()
  expect((await at.fetched(film?.url ?? ''))?.status).toBe(404)
})

test('it answers nothing but the films of its own pages', async () => {
  const at = browser()
  const film = await (await opened(at)).coming
  expect(at.fetched(`${PLACE}/index.js`)).toBeNull()
  expect(at.fetched(`${PLACE}/film/short`)).toBeNull()
  expect(at.fetched(film?.url.replace(PLACE, 'https://other.example') ?? '')).toBeNull()
  // A page that is not the site's own has no client of it.
  expect((await at.fetched(film?.url ?? '', 'stranger'))?.status).toBe(404)
  film?.stop()
})

test('the worker goes with the last film, and one left behind as a page starts', async () => {
  const at = browser()
  const door = workerDoor(at.workers, new Shelf())
  const open = async () => {
    const computer = filmComputer(SIZE)
    const [film] = await Promise.all([door(computer.read, 'video/mp4', never), computer.run()])
    return film
  }
  const [one, other] = [await open(), await open()]
  one?.stop()
  await until(() => at.shared() === 1)
  expect(at.log).not.toContain('unregister')
  // Another page of the site that starts meanwhile leaves it alone too.
  await letWorkerGo(at.workers)
  expect(at.log).not.toContain('unregister')
  other?.stop()
  await until(() => at.log.includes('unregister'))
  expect(at.log.filter((each) => each === 'unregister').length).toBe(1)
})

test('with no worker in time a film a page can hold is read whole; a longer one waits on', async () => {
  const at = browser({ controls: false })
  const small = await opened(at, SIZE, 1)
  expect(await small.coming).toBeNull()
  expect(small.computer.live().length).toBe(0)
  const long = await opened(at, 300_000_000, 1)
  let gaveUp = false
  void long.coming.then(() => (gaveUp = true))
  await until(() => gaveUp)
  expect(gaveUp).toBe(false)
  for (const take of at.waiting) take()
  const film = await long.coming
  expect(film?.url).toContain('/film/')
  film?.stop()
})

test('the site’s policy lets this worker alone run, and its server knows no films', () => {
  expect(/worker-src ([^;]+);/.exec(nginx)?.[1]).toBe('$http_host/film-worker.js')
  expect(nginx).toMatch(/location \/film\/ \{\s*return 404;/)
})
