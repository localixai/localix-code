/**
 * A film played in a browser (TERM-174): its player asks an address of this site, `film/<name>`, which
 * the page's service worker (`film-worker.js`) hands back to the page whose player it is, and the film
 * in the page answers (`film.ts`). Without the worker the address leads nowhere: the site's server
 * knows no films. The worker is asked for with the first film, and let go of once no page of the site
 * plays one: a lock every playing page shares says so, and a page left in the middle gives it back.
 */
import type { OpenStream } from '@localix-code/ui'

import { Film } from './film.ts'
import { fieldsOf, secret, spanOf } from './http.ts'
import type { Shelf } from './shelf.ts'

/** The words between the page and the worker: both say which they speak. */
const SPEAKS = 1
const PLAYS = 'localix-films'
/** How long a worker is waited for before the film is read whole instead, and up to what size it is:
 *  a longer one has no other way, and waits on. */
const WITHIN_MS = 15_000
const WHOLE = 128 * 1024 * 1024
/** What the first read brings before the player can ask at all. */
const EARLY = 64 * 1024

/** What one message to the worker holds at most: it is asked for as the player takes it. */
const PIECE = 64 * 1024

interface Served {
  readonly film: Film
  readonly type: string
}

/** What the worker asks of the page, and of an ask under way. */
interface FilmAsk {
  readonly film: number
  readonly name: string
  readonly method: string
  readonly range: string | null
}

const isAsk = (data: unknown): data is FilmAsk =>
  typeof data === 'object' && data !== null && 'film' in data && data.film === SPEAKS

/** The part of the browser's service workers this needs; a fake in a test. */
export interface Workers {
  readonly container: Pick<
    ServiceWorkerContainer,
    'addEventListener' | 'controller' | 'register' | 'getRegistration'
  >
  readonly locks: Pick<LockManager, 'request'>
  /** The worker's address for this release of the page. */
  readonly script: string
  /** What the page's addresses are relative to. */
  readonly base: string
}

/** Answers one ask of the player over `port`. */
async function answerOver(
  { method, range }: Pick<FilmAsk, 'method' | 'range'>,
  served: Served | undefined,
  port: MessagePort,
): Promise<void> {
  if (served === undefined) return port.postMessage({ status: 404 })
  const { film, type } = served
  const { size } = await film.known
  const span = spanOf(range, size)
  if (span === null)
    return port.postMessage({ status: 416, fields: { 'Content-Range': `bytes */${size}` } })
  const fields = Object.fromEntries(
    fieldsOf(type, span, size).map((field) => field.split(': ') as [string, string]),
  )
  if (method === 'GET') {
    const ask = film.ask(span.from, span.to)
    let left = span.to - span.from
    const says: Readonly<Record<string, () => void>> = {
      gone: ask.close,
      more: () =>
        void ask.next(PIECE).then(
          (some) => {
            // Let go for a newer ask before its end: the player is told, not left with a part.
            if (some === null) return port.postMessage(left > 0 ? { failed: true } : {})
            left -= some.length
            // Its own copy: the film's stays in the page.
            const { buffer } = some.slice()
            return port.postMessage({ bytes: buffer }, [buffer])
          },
          () => port.postMessage({ failed: true }),
        ),
    }
    port.addEventListener('message', ({ data }) => says[String(data)]?.())
    port.start()
  }
  return port.postMessage({ status: span.part ? 206 : 200, fields })
}

/** Has the worker control this page; rejects where the browser refuses one. */
async function controlled({ container, script, base }: Workers): Promise<void> {
  const url = new URL(script, base).href
  const ready = () => container.controller?.scriptURL === url
  const heard = new AbortController()
  const came = new Promise<void>((got) => {
    const changed = () => (ready() ? got() : undefined)
    container.addEventListener('controllerchange', changed, { signal: heard.signal })
  })
  try {
    await container.register(url, { scope: './', updateViaCache: 'none' })
    if (!ready()) await came
  } finally {
    heard.abort()
  }
}

/** Lets go of a worker no page plays by: this page's last film ended, or one was left behind. */
export const letWorkerGo = ({ container, locks }: Workers): Promise<unknown> =>
  locks.request(PLAYS, { ifAvailable: true }, async (lock) => {
    if (lock !== null) await (await container.getRegistration('./'))?.unregister()
  })

/** Says that this page plays, until the returned call, which resolves once that is given back. */
function plays(locks: Workers['locks']): Promise<() => Promise<unknown>> {
  return new Promise((held, no) => {
    const lock: Promise<unknown> = locks.request(
      PLAYS,
      { mode: 'shared' },
      () =>
        new Promise<void>((stop) =>
          held(() => {
            stop()
            return lock
          }),
        ),
    )
    lock.catch(no)
  })
}

const later = (ms: number): Promise<false> => new Promise((ok) => setTimeout(() => ok(false), ms))

/** The way a browser plays a file as it comes. */
export function workerDoor(workers: Workers, shelf: Shelf, within = WITHIN_MS): OpenStream {
  const films = new Map<string, Served>()
  let listens = false
  const listen = () => {
    if (listens) return
    listens = true
    workers.container.addEventListener('message', ({ data, ports: [port] }) => {
      if (!isAsk(data) || port === undefined) return
      answerOver(data, films.get(data.name), port).catch(() => port.postMessage({ status: 404 }))
    })
  }
  return async (read, type, changed) => {
    listen()
    const early = workers.container.controller === null ? { first: EARLY } : {}
    const film = new Film({ read, shelf, changed, ...early })
    const name = secret()
    films.set(name, { film, type })
    let over = false
    let release: (() => Promise<unknown>) | null = null
    const stop = () => {
      if (over) return
      over = true
      film.stop()
      films.delete(name)
      Promise.resolve(release?.())
        .then(() => letWorkerGo(workers))
        .catch(() => undefined)
    }
    const way = plays(workers.locks).then((given) => {
      if (over) return void given()
      release = given
      return controlled(workers)
    })
    way.catch(() => undefined)
    try {
      const stamp = await film.known
      const soon = way.then(() => true)
      const came = stamp.size > WHOLE ? await soon : await Promise.race([soon, later(within)])
      if (!came) {
        stop()
        return null
      }
      const url = new URL(`film/${name}`, workers.base).href
      return { url, stamp, stop, told: (now) => film.told(now), given: () => film.given > 0 }
    } catch (error) {
      stop()
      throw error
    }
  }
}
