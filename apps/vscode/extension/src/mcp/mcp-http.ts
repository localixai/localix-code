/**
 * The HTTP door of the editor's MCP server (the protocol's Streamable HTTP, JSON answers only):
 * it listens on 127.0.0.1 at a port the system picks, answers only a POST to `/mcp` that carries
 * the bearer token made for this window, and refuses any request with an `Origin`, which only a
 * web page sends, so no site the person visits can reach the editor's tools. A notification gets
 * 202 and no body; a request its JSON-RPC answer.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'

import type { Toolbox } from '@localix-code/runtime'
import { answer } from '@localix-code/runtime'

export interface McpHttp {
  readonly url: string
  readonly token: string
  readonly close: () => void
}

/** A body bigger than this is refused: tool arguments are small. */
const MAX_BODY = 1024 * 1024

function same(given: string, token: string): boolean {
  const a = Buffer.from(given)
  const b = Buffer.from(token)
  return a.length === b.length && timingSafeEqual(a, b)
}

function send(res: ServerResponse, status: number, body?: object): void {
  if (body === undefined) {
    res.writeHead(status).end()
    return
  }
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
}

async function bodyOf(req: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))
    size += part.length
    if (size > MAX_BODY) return null
    chunks.push(part)
  }
  return Buffer.concat(chunks).toString('utf8')
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}

async function handle(box: Toolbox, token: string, req: IncomingMessage, res: ServerResponse) {
  if ((req.url ?? '').split('?')[0] !== '/mcp') return send(res, 404)
  if (req.method !== 'POST') return send(res, 405)
  if (req.headers.origin !== undefined) return send(res, 403)
  const auth = req.headers.authorization ?? ''
  if (!auth.startsWith('Bearer ') || !same(auth.slice('Bearer '.length), token)) {
    return send(res, 401)
  }
  const text = await bodyOf(req)
  if (text === null) return send(res, 413)
  const message = parsed(text)
  if (message === undefined) {
    return send(res, 400, {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: 'not JSON' },
    })
  }
  const reply = await answer(box, message)
  return reply === null ? send(res, 202) : send(res, 200, reply)
}

/** Starts the server; `close` stops it. */
export async function serveMcp(box: Toolbox): Promise<McpHttp> {
  const token = randomBytes(32).toString('base64url')
  const server = createServer((req, res) => {
    handle(box, token, req, res).catch(() => {
      if (!res.headersSent) send(res, 500)
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  const port = typeof address === 'object' && address !== null ? address.port : 0
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    token,
    close: () => {
      server.close()
      server.closeAllConnections()
    },
  }
}
