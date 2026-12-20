// A WebSocket client written from RFC 6455 for the relay's cases (docs/RELAY.md): it sends any
// headers and subprotocols, sees the HTTP answer of a refused upgrade (426, 401, 503), masks what
// it sends, answers pings, and reads every frame the relay sends, text, binary or close, so a
// case can assert on the exact close code and reason. One socket per call, no extensions.
import { connect } from 'node:net'
import { createHash, randomBytes } from 'node:crypto'

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
const OP = { continuation: 0, text: 1, binary: 2, close: 8, ping: 9, pong: 10 }

// One frame, masked as a client's must be.
export function frame(opcode, payload = Buffer.alloc(0), { fin = true } = {}) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload)
  const len = data.length
  const head = len < 126 ? Buffer.alloc(2) : len < 65536 ? Buffer.alloc(4) : Buffer.alloc(10)
  head[0] = (fin ? 0x80 : 0) | opcode
  if (len < 126) head[1] = 0x80 | len
  else if (len < 65536) {
    head[1] = 0x80 | 126
    head.writeUInt16BE(len, 2)
  } else {
    head[1] = 0x80 | 127
    head.writeBigUInt64BE(BigInt(len), 2)
  }
  const mask = randomBytes(4)
  const body = Buffer.alloc(len)
  for (let i = 0; i < len; i += 1) body[i] = data[i] ^ mask[i & 3]
  return Buffer.concat([head, mask, body])
}

// The whole frames at the start of `buf`: [{ opcode, fin, payload }], and the bytes after them.
function readFrames(buf) {
  const frames = []
  let at = 0
  for (;;) {
    if (buf.length - at < 2) break
    const b0 = buf[at]
    const b1 = buf[at + 1]
    let len = b1 & 0x7f
    let off = at + 2
    if (len === 126) {
      if (buf.length - off < 2) break
      len = buf.readUInt16BE(off)
      off += 2
    } else if (len === 127) {
      if (buf.length - off < 8) break
      len = Number(buf.readBigUInt64BE(off))
      off += 8
    }
    if (b1 & 0x80) off += 4 // a server never masks; a mask key would be skipped
    if (buf.length - off < len) break
    frames.push({ opcode: b0 & 0x0f, fin: Boolean(b0 & 0x80), masked: Boolean(b1 & 0x80), payload: buf.subarray(off, off + len) })
    at = off + len
  }
  return { frames, rest: buf.subarray(at) }
}

// Opens `url` (ws://) with `headers` ([[name, value]]) and `protocols`. Resolves to
// { status, headers, socket } where `socket` is a Ws when the answer was 101, else null.
export function dialWs(url, { headers = [], protocols = ['localix-relay.v2'], timeout = 10000 } = {}) {
  const u = new URL(url)
  const key = randomBytes(16).toString('base64')
  return new Promise((resolve, reject) => {
    const socket = connect(Number(u.port), u.hostname)
    let buf = Buffer.alloc(0)
    let done = false
    const timer = setTimeout(() => fail(new Error(`no answer to the upgrade of ${url} in ${timeout} ms`)), timeout)
    const fail = (err) => {
      if (done) return
      done = true
      clearTimeout(timer)
      socket.destroy()
      reject(err)
    }
    const onData = (chunk) => {
      buf = Buffer.concat([buf, chunk])
      const end = buf.indexOf('\r\n\r\n')
      if (end < 0) return
      done = true
      clearTimeout(timer)
      socket.off('data', onData)
      const head = buf.subarray(0, end).toString('latin1').split('\r\n')
      const status = Number(/^HTTP\/1\.1 (\d{3})/.exec(head[0])?.[1] ?? 0)
      const answer = {}
      for (const line of head.slice(1)) {
        const i = line.indexOf(':')
        if (i > 0) answer[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim()
      }
      if (status !== 101) {
        socket.destroy()
        resolve({ status, headers: answer, socket: null })
        return
      }
      const accept = createHash('sha1').update(key + GUID).digest('base64')
      if (answer['sec-websocket-accept'] !== accept) return fail(new Error('a wrong Sec-WebSocket-Accept'))
      resolve({ status, headers: answer, socket: new Ws(socket, buf.subarray(end + 4)) })
    }
    socket.on('data', onData)
    socket.on('error', fail)
    socket.on('connect', () => {
      const lines = [`GET ${u.pathname}${u.search} HTTP/1.1`, `Host: ${u.host}`, 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Key: ${key}`, 'Sec-WebSocket-Version: 13']
      if (protocols.length) lines.push(`Sec-WebSocket-Protocol: ${protocols.join(', ')}`)
      for (const [name, value] of headers) lines.push(`${name}: ${value}`)
      socket.write(`${lines.join('\r\n')}\r\n\r\n`)
    })
  })
}

// An open socket. `next()` resolves to the next message the relay sends:
// { type: 'text', text } | { type: 'binary', data } | { type: 'close', code, reason } | { type: 'end' }
// (the connection ended without a close frame); pings are counted in `pings` and answered unless
// `mute` is set, which makes a peer the relay hears nothing from.
export class Ws {
  constructor(socket, rest) {
    this.socket = socket
    this.buf = Buffer.alloc(0)
    this.queue = []
    this.waiting = []
    this.pings = 0
    this.mute = false
    this.closed = null
    this.parts = []
    socket.on('data', (chunk) => this.take(chunk))
    socket.on('close', () => this.push({ type: 'end' }))
    socket.on('error', () => this.push({ type: 'end' }))
    if (rest.length) this.take(rest)
  }

  take(chunk) {
    const { frames, rest } = readFrames(Buffer.concat([this.buf, chunk]))
    this.buf = Buffer.from(rest)
    for (const f of frames) this.onFrame(f)
  }

  onFrame({ opcode, fin, payload }) {
    if (opcode === OP.ping) {
      this.pings += 1
      if (!this.mute) this.write(frame(OP.pong, payload))
    } else if (opcode === OP.close) {
      const code = payload.length >= 2 ? payload.readUInt16BE(0) : 1005
      this.closed = { type: 'close', code, reason: payload.subarray(2).toString('utf8') }
      this.write(frame(OP.close, payload.subarray(0, 2)))
      this.push(this.closed)
    } else if (opcode !== OP.pong) {
      this.parts.push({ opcode, payload: Buffer.from(payload) })
      if (!fin) return
      const first = this.parts[0].opcode
      const data = Buffer.concat(this.parts.map((p) => p.payload))
      this.parts = []
      this.push(first === OP.text ? { type: 'text', text: data.toString('utf8') } : { type: 'binary', data })
    }
  }

  push(message) {
    if (this.ended) return
    if (message.type === 'end') this.ended = true
    const w = this.waiting.shift()
    if (w) w(message)
    else this.queue.push(message)
  }

  write(bytes) {
    if (!this.socket.destroyed) this.socket.write(bytes, () => undefined)
  }

  // The next message, or { type: 'timeout' } after `ms`; the relay's word on a stream's client,
  // which begins a machine's end of every stream (docs/RELAY.md, "Streams"), is passed over:
  // `nextRaw` reads it (relay/client-word.test.mjs).
  async next(ms = 10000) {
    const m = await this.nextRaw(ms)
    return m.type === 'text' && m.text.startsWith('{"client":') ? this.nextRaw(ms) : m
  }

  // The next message as it came, or { type: 'timeout' } after `ms`.
  nextRaw(ms = 10000) {
    if (this.queue.length) return Promise.resolve(this.queue.shift())
    if (this.ended) return Promise.resolve(this.closed ?? { type: 'end' })
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.waiting = this.waiting.filter((w) => w !== done)
        resolve({ type: 'timeout' })
      }, ms)
      const done = (m) => {
        clearTimeout(timer)
        resolve(m)
      }
      this.waiting.push(done)
    })
  }

  // The next message that is not a text or binary frame: the close, the end, or a timeout.
  async closing(ms = 10000) {
    const until = Date.now() + ms
    for (;;) {
      const m = await this.next(Math.max(1, until - Date.now()))
      if (m.type !== 'text' && m.type !== 'binary') return m
    }
  }

  sendText(text) {
    this.write(frame(OP.text, Buffer.from(text, 'utf8')))
  }

  sendBinary(data) {
    this.write(frame(OP.binary, data))
  }

  // A close frame with `code`, then the end of the connection.
  close(code = 1000) {
    const payload = Buffer.alloc(2)
    payload.writeUInt16BE(code, 0)
    this.write(frame(OP.close, payload))
  }

  destroy() {
    this.socket.destroy()
  }
}
