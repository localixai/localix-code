/**
 * Downloads for the install of localixd, over Node's own `https`: Obsidian's window is a page, so
 * its `fetch` is held to the origins a server allows and hides a redirect. No redirect is followed
 * here; the caller decides (`packages/local-daemon`).
 */
import type { IncomingMessage } from 'node:http'
import { get } from 'node:https'

import type { Net } from '@localix-code/local-daemon'

/** The answer's body as the page's own stream, read no faster than it is taken. */
function bodyOf(message: IncomingMessage): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start: (body) => {
      message.on('data', (chunk: Buffer) => {
        body.enqueue(new Uint8Array(chunk))
        if ((body.desiredSize ?? 1) <= 0) message.pause()
      })
      message.once('end', () => body.close())
      message.once('error', (error) => body.error(error))
    },
    pull: () => void message.resume(),
    cancel: () => void message.destroy(),
  })
}

function headersOf(message: IncomingMessage): Headers {
  const headers = new Headers()
  for (const [name, value] of Object.entries(message.headers))
    if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value)
  return headers
}

/** Statuses a `Response` may have no body with. */
const EMPTY = new Set([204, 205, 304])

export const nodeNet: Net = (url, { signal, headers }) =>
  new Promise((resolve, reject) => {
    const asked = get(url, { headers }, (message) => {
      const status = message.statusCode ?? 502
      if (EMPTY.has(status)) message.resume()
      resolve(
        new Response(EMPTY.has(status) ? null : bodyOf(message), {
          status,
          headers: headersOf(message),
        }),
      )
      signal.addEventListener('abort', () => message.destroy(new Error('aborted')), { once: true })
    })
    asked.once('error', reject)
    const stop = (): void => void asked.destroy(new Error('aborted'))
    if (signal.aborted) stop()
    else signal.addEventListener('abort', stop, { once: true })
  })
