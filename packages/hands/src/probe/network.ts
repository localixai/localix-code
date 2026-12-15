/**
 * The page's own requests, for whether it is still working and for how long an action waits for
 * the answers it asked for; and where an action begins.
 */
import { stay } from './changes'
import { nth } from './nth'
import { missing, part, textOf } from './start'
import { listen, quietFrames } from './told'

// The page's own requests, for whether it is still working (`busy`) and for how long an action
// waits for the answers it asked for (`settle`). Fetch and XHR are wrapped as the probe starts,
// before any page script. Only the page's own site counts, by its registrable domain (the
// calls www.shop.com makes to api.shop.com are its own); third-party traffic (ads, analytics)
// never ends and is not the page's content. A request repeated at a steady pace (a poll, a
// heartbeat) is the page living, not working: from its third start at a steady interval its
// shape no longer counts. A request older than INFLIGHT_MAX is a long poll.
const INFLIGHT_MAX = 5000
// A request this soon after an action began is the action's, never taken for a poll.
const CAUSED_MS = 1000
const inflight = new Map<number, number>()
const starts = new Map<string, number[]>()
const polls = new Set<string>()
let requests = 0
// When the latest action began (`begin`): its requests are the ones `settle` waits for.
let opStart = -Infinity

// An action starts: a document it replaces is noticed from here, and what the page announces
// or asks from here on is the action's (told.ts).
export function begin(): void {
  stay()
  opStart = performance.now()
  listen()
  quietFrames()
}

// The registrable domain of `host`, by a rule of thumb that needs no list: the last two labels,
// or three under a short second level of a country's domain (shop.co.uk).
const SHORT_SECOND = /^(co|com|net|org|gov|edu|ac|ne|or|go|gob|nic|mil)$/
const siteOf = (host: string): string => {
  if (!host.includes('.') || /^[\d.]+$/.test(host) || host.includes(':')) return host
  const parts = host.split('.')
  const country = parts.length > 2 && nth(parts, parts.length - 1).length === 2
  return parts.slice(country && SHORT_SECOND.test(nth(parts, parts.length - 2)) ? -3 : -2).join('.')
}
const own = (url: string): boolean => {
  try {
    return siteOf(new URL(url, location.href).hostname) === siteOf(location.hostname)
  } catch {
    return false
  }
}

// Whether `shape` (a method and an address, digits blurred) is polled: three starts or more,
// the last two intervals at least 50 ms and within half of each other.
const polled = (shape: string, now: number): boolean => {
  if (polls.has(shape)) return true
  const times = (starts.get(shape) || []).concat(now).slice(-4)
  starts.delete(shape)
  starts.set(shape, times)
  if (starts.size > 200) {
    const oldest = starts.keys().next()
    if (!oldest.done) starts.delete(oldest.value)
  }
  if (times.length < 3) return false
  const a = nth(times, times.length - 2) - nth(times, times.length - 3)
  const b = nth(times, times.length - 1) - nth(times, times.length - 2)
  if (a < 50 || b < 50 || Math.abs(a - b) > Math.max(a, b) / 2) return false
  polls.add(shape)
  return true
}

const track = (method: unknown, url: string, promise: Promise<unknown>): void => {
  if (!own(url)) return
  const now = performance.now()
  const shape = `${textOf(method || 'GET').toUpperCase()} ${url.replace(/\d+/g, '#')}`
  if (polled(shape, now) && now - opStart > CAUSED_MS) return
  const id = ++requests
  inflight.set(id, now)
  const done = () => inflight.delete(id)
  promise.then(done, done)
}

/** Fetch and XHR wrapped, so each request of the page's own site is counted while it is out. */
export function watchRequests(): void {
  const nativeFetch = window.fetch
  if (nativeFetch) {
    // Typed as the page's `fetch` is: the checks' runtime adds members of its own to the type.
    window.fetch = function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
      const result = nativeFetch.call(this, input, init)
      // What it was handed: an address, a URL or a Request, whose method and address are read
      // off it where it has them.
      const given = typeof input === 'object' ? input : null
      track(
        init?.method || (given && 'method' in given ? given.method : undefined),
        (given && 'url' in given ? given.url : undefined) ?? textOf(input),
        result,
      )
      return result
    } as typeof fetch
  }
  watchXhr()
}

// `open` and `send` as the page had them, the ones the wrapped methods call: `open` takes two
// arguments or five, and how many it was given counts: they pass on as given.
function watchXhr(): void {
  const proto = XMLHttpRequest.prototype
  const nativeOpen = part(proto, 'open', 'value') ?? missing
  const nativeSend = part(proto, 'send', 'value') ?? missing
  const requested = new WeakMap<XMLHttpRequest, [string, string]>()
  proto.open = function (
    this: XMLHttpRequest,
    method: string,
    url: string | URL,
    ...rest: unknown[]
  ) {
    requested.set(this, [method, String(url)])
    return nativeOpen(this, method, url, ...rest)
  }
  proto.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
    const [method, url] = requested.get(this) || ['GET', '']
    track(
      method,
      url,
      new Promise((resolve) => this.addEventListener('loadend', resolve, { once: true })),
    )
    return nativeSend(this, body)
  }
}

const fresh = (start: number): boolean => performance.now() - start < INFLIGHT_MAX
export const fetching = (): boolean => [...inflight.values()].some(fresh)
// Whether a request the latest action started is still out.
export const awaited = (): boolean =>
  [...inflight.values()].some((start) => start >= opStart && fresh(start))
