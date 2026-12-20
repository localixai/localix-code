// An account's trust log as a device writes it (docs/RELAY.md, "Trust log"), made with
// node:crypto alone, so these cases check the relay against a second implementation of the
// entries: their bytes, the key ids, a device's proof of its own key, and the hash chain; and the
// log's endpoints, `GET /v1/log` and `POST /v1/log`.
import { createHash, randomBytes } from 'node:crypto'

const TRUST_DOMAIN = Buffer.from('localix-trust/1\0', 'ascii')
const POP_DOMAIN = Buffer.from('localix-trust/1 pop\0', 'ascii')
export const KIND = { genesis: 1, add: 2, remove: 3, rename: 4, enrollKey: 5 }
export const ZERO_HEAD = '0'.repeat(64)

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest()
const u64 = (n) => {
  const b = Buffer.alloc(8)
  b.writeBigUInt64BE(BigInt(n), 0)
  return b
}

// `bytes` behind their length, a u16 big-endian.
export function prefixed(bytes) {
  const b = Buffer.from(bytes)
  const len = Buffer.alloc(2)
  len.writeUInt16BE(b.length, 0)
  return Buffer.concat([len, b])
}

// The id of an Ed25519 key: the first 16 bytes of its SHA-256.
export const keyId = (publicKey) => sha256(publicKey).subarray(0, 16)

// A device in a body: its keys, name and platform, and its key's signature over them and the log.
export function deviceBody(logId, dev, { noise = randomBytes(32), name = 'box', platform = 'linux' } = {}) {
  const fields = Buffer.concat([dev.publicKey, noise, prefixed(Buffer.from(name)), prefixed(Buffer.from(platform))])
  const pop = dev.sign(Buffer.concat([POP_DOMAIN, logId, fields]))
  return Buffer.concat([fields, pop])
}

export const enrollKeyBody = (publicKey, expiresAt, label = 'setup') => Buffer.concat([publicKey, u64(expiresAt), prefixed(Buffer.from(label))])
export const renameBody = (id, name) => Buffer.concat([id, prefixed(Buffer.from(name))])

// `U` and `E` of an entry: `signer` signs `U`.
export function entry({ logId, seq, prev, kind, signer, body }) {
  const u = Buffer.concat([TRUST_DOMAIN, logId, u64(seq), prev, Buffer.from([kind]), keyId(signer.publicKey), prefixed(body)])
  return { u, e: Buffer.concat([u, signer.sign(u)]) }
}

// What a device knows of its account's log: the id, the tip, and who signs by default.
export class Book {
  constructor(founder, logId = randomBytes(16)) {
    this.founder = founder
    this.logId = logId
    this.seq = 0
    this.head = Buffer.alloc(32)
  }

  // The next entry's bytes, signed by `signer` (the founder by default); not yet taken.
  next(kind, body, signer = this.founder) {
    return entry({ logId: this.logId, seq: this.seq + 1, prev: this.head, kind, signer, body }).e
  }

  genesis() {
    return this.next(KIND.genesis, deviceBody(this.logId, this.founder))
  }

  // `bytes` was taken: it is the tip now.
  took(bytes) {
    this.seq += 1
    this.head = sha256(bytes)
  }
}

// `GET /v1/log?after=` with `token`: { status, json }.
export async function readLog(env, token, after) {
  const query = after === undefined ? '' : `?after=${after}`
  const res = await fetch(`${env.origin}/v1/log${query}`, { headers: { authorization: `Bearer ${token}` } })
  return { status: res.status, json: await res.json().catch(() => null), headers: res.headers }
}

// `POST /v1/log` of the entry `bytes` with `token` (or of `body` as it is): { status, json }.
export async function postLog(env, token, bytes, { body } = {}) {
  const res = await fetch(`${env.origin}/v1/log`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body ?? JSON.stringify({ entry: Buffer.from(bytes).toString('base64url') }),
  })
  return { status: res.status, json: await res.json().catch(() => null) }
}

// Posts `bytes`, which must be taken, and moves `book`'s tip.
// `rid`, when given, names the request the entry finishes (docs/RELAY.md, "Enrollment").
export async function take(env, token, book, bytes, { rid } = {}) {
  const body = rid ? JSON.stringify({ entry: Buffer.from(bytes).toString('base64url'), rid }) : undefined
  const r = await postLog(env, token, bytes, { body })
  if (r.status !== 201) throw new Error(`POST /v1/log answered ${r.status} ${JSON.stringify(r.json)}`)
  book.took(bytes)
  if (r.json.seq !== book.seq || r.json.head !== book.head.toString('hex')) throw new Error(`the tip ${JSON.stringify(r.json)} is not the book's`)
  return r
}

// The account a token is of: its `sub`.
const subOf = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')).sub

// The books of the accounts these cases made devices for, by the relay's address and `sub`; each
// account's appends one at a time.
const accounts = new Map()

// The book of `token`'s account at the relay of `env`, when it has one.
export const bookOf = (env, token) => accounts.get(`${env.address ?? env.origin} ${subOf(token)}`)?.book

// Makes `dev` one of `token`'s account's log: the genesis when there is none, else an `add`
// signed by the founder. Done once per device.
export function trust(env, token, dev) {
  const at = `${env.address ?? env.origin} ${subOf(token)}`
  const account = accounts.get(at) ?? { book: null, devices: new Set(), queue: Promise.resolve() }
  accounts.set(at, account)
  const step = account.queue.then(async () => {
    if (account.devices.has(dev.id)) return
    if (account.book === null) {
      const book = new Book(dev)
      await take(env, token, book, book.genesis())
      account.book = book
    } else {
      const book = account.book
      await take(env, token, book, book.next(KIND.add, deviceBody(book.logId, dev)))
    }
    account.devices.add(dev.id)
  })
  account.queue = step.catch(() => undefined)
  return step
}

// Forgets that `dev` is in its account's log, after a case removed it.
export function forget(env, token, dev) {
  accounts.get(`${env.address ?? env.origin} ${subOf(token)}`)?.devices.delete(dev.id)
}
