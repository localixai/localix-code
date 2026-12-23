/**
 * The page's end of the port: localixd's connections carried by the app (the SDK's `Transport`
 * over `connect`, `say` and `said`), and the questions about its screens (`read`).
 */
import type { Transport, TransportListener } from '@localix-ai/localixd-sdk'

import type { FromApp, FromPage } from './protocol.ts'

/** The part of a `MessagePort` used; a test passes a fake. */
export interface PortLike {
  postMessage(message: FromPage): void
}

interface Line {
  readonly opened: (transport: Transport) => void
  readonly refused: (why: Error) => void
  listener: TransportListener | null
  /** What came before anyone listened, in its order. */
  readonly early: string[]
  over: Error | null
  isOpen: boolean
}

type OfLink = Extract<FromApp, { readonly link: number }>

export interface Links {
  readonly connect: () => Promise<Transport>
  readonly heard: (message: OfLink) => void
}

export function links(port: PortLike): Links {
  const lines = new Map<number, Line>()
  let last = 0
  const end = (link: number, why: Error): void => {
    const line = lines.get(link)
    if (line === undefined) return
    lines.delete(link)
    line.over = why
    if (line.isOpen) line.listener?.end(why)
    else line.refused(why)
  }
  const transportOf = (link: number, line: Line): Transport => ({
    send: (text) => {
      if (line.over === null) port.postMessage({ type: 'say', link, text })
    },
    start: (listener) => {
      line.listener = listener
      for (const text of line.early.splice(0)) listener.message(text)
      if (line.over !== null) listener.end(line.over)
    },
    close: () => {
      if (line.over !== null) return
      port.postMessage({ type: 'leave', link })
      end(link, new Error('closed by the page'))
    },
  })
  const HEARD: { readonly [K in OfLink['type']]: (m: Extract<OfLink, { type: K }>) => void } = {
    open: ({ link }) => {
      const line = lines.get(link)
      if (line === undefined || line.isOpen) return
      line.isOpen = true
      line.opened(transportOf(link, line))
    },
    said: ({ link, text }) => {
      const line = lines.get(link)
      if (line?.listener) line.listener.message(text)
      else line?.early.push(text)
    },
    closed: ({ link, why }) => end(link, new Error(why)),
  }
  return {
    connect: () =>
      new Promise((opened, refused) => {
        last += 1
        lines.set(last, { opened, refused, listener: null, early: [], over: null, isOpen: false })
        port.postMessage({ type: 'connect', link: last })
      }),
    heard: (message) => (HEARD[message.type] as (m: OfLink) => void)(message),
  }
}

/** How long the app may take to put a screen into words before the message goes without it. */
const READ_MS = 10_000

export interface Screens {
  readonly read: (at: string) => Promise<string | null>
  readonly heard: (message: Extract<FromApp, { readonly type: 'text' }>) => void
}

/** Asks the app for its screens' texts. */
export function screens(port: PortLike, most: number = READ_MS): Screens {
  const asks = new Map<number, (text: string | null) => void>()
  let last = 0
  return {
    read: (at) =>
      new Promise((resolve) => {
        last += 1
        const ask = last
        const late = setTimeout(() => {
          asks.delete(ask)
          resolve(null)
        }, most)
        asks.set(ask, (text) => {
          clearTimeout(late)
          asks.delete(ask)
          resolve(text)
        })
        port.postMessage({ type: 'read', ask, at })
      }),
    heard: ({ ask, text }) => asks.get(ask)?.(text),
  }
}
