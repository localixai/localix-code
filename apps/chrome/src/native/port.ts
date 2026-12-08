/**
 * localixd as Chrome starts it: `chrome.runtime.connectNative` runs the host localixd wrote for
 * this extension (`localixd browsers`, which its installer runs), and the connection is the SDK's
 * transport once localixd said hello. Nothing to type: no port, no token, only this machine.
 * When the host cannot start, the rejection says why in one of a few kinds the panel shows a
 * way out for; Chrome says it only in `runtime.lastError`, by these words.
 */
import type { Transport, TransportListener } from '@localix-ai/localixd-sdk'

import type { Hello } from './pieces.ts'
import { joiner, piecesOf, readHello, readPiece } from './pieces.ts'

/** The host's name, as localixd writes it (`localixd_browsers::HOST`). */
export const HOST = 'ai.localix.localixd'

/** The part of `chrome.runtime.Port` the connection uses; a test passes a fake. */
export interface NativePort {
  postMessage(message: unknown): void
  disconnect(): void
  readonly onMessage: { addListener(listen: (message: unknown) => void): void }
  readonly onDisconnect: { addListener(listen: () => void): void }
}

/**
 * Why localixd did not answer: not installed, or installed before it could start for a browser;
 * installed for another extension; or it started and ended before its hello (one too old to know
 * browsers, or one that failed).
 */
export type Problem = 'missing' | 'forbidden' | 'ended'

export class NativeProblem extends Error {
  readonly problem: Problem
  constructor(problem: Problem, said: string) {
    super(said)
    this.problem = problem
  }
}

/** Chrome's words for each problem (`extensions/browser/api/messaging/native_message_port`). */
export function problemOf(said: string | undefined): Problem {
  if (said?.includes('not found') === true) return 'missing'
  if (said?.includes('forbidden') === true) return 'forbidden'
  return 'ended'
}

export interface Opened {
  readonly hello: Hello
  readonly transport: Transport
}

export interface NativeDeps {
  /** Starts the host: `chrome.runtime.connectNative(HOST)`. */
  readonly connect: () => NativePort
  /** What Chrome said went wrong, read as the port ends: `chrome.runtime.lastError?.message`. */
  readonly lastError: () => string | undefined
}

/** Starts localixd and settles once it said hello, or once it ended before it did. */
export function openNative({ connect, lastError }: NativeDeps): Promise<Opened> {
  return new Promise((resolve, reject) => {
    const port = connect()
    let listener: TransportListener | null = null
    let hello: Hello | null = null
    let over: unknown = null
    const early: string[] = []
    const join = joiner()
    const end = (reason: unknown): void => {
      if (over !== null) return
      over = reason
      if (hello === null) reject(reason)
      listener?.end(reason)
    }
    const transport: Transport = {
      send: (text) => {
        if (over === null) for (const piece of piecesOf(text)) port.postMessage(piece)
      },
      start: (heard) => {
        listener = heard
        for (const text of early.splice(0)) heard.message(text)
        if (over !== null) heard.end(over)
      },
      close: () => {
        port.disconnect()
        end(new Error('closed by the panel'))
      },
    }
    const refuse = (said: string): void => {
      port.disconnect()
      end(new NativeProblem('ended', said))
    }
    port.onMessage.addListener((message) => {
      if (over !== null) return
      if (hello === null) {
        hello = readHello(message)
        if (hello === null) refuse('localixd said no hello')
        else resolve({ hello, transport })
        return
      }
      const piece = readPiece(message)
      if (piece === null) return refuse('localixd said what is no piece of a line')
      let line: string | null
      try {
        line = join(piece)
      } catch (error) {
        return refuse(String(error))
      }
      if (line === null) return
      if (listener === null) early.push(line)
      else listener.message(line)
    })
    port.onDisconnect.addListener(() => {
      const said = lastError()
      end(new NativeProblem(problemOf(said), said ?? 'localixd ended'))
    })
  })
}
