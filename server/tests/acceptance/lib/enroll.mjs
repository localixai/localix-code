// The two ends of an enrollment as devices run it (docs/RELAY.md, "Enrollment"), with
// node:crypto: the new device N's request, commitment and reveal, a trusted device A's accept,
// and the six-digit code both compute from the transcript. The relay only passes these frames;
// these helpers let a case run a whole enrollment against it.
import { createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes } from 'node:crypto'
import { deviceBody, prefixed, sha256 } from './trust.mjs'

const SPKI_X25519 = Buffer.from('302a300506032b656e032100', 'hex')
const b64 = (bytes) => Buffer.from(bytes).toString('base64url')
const raw = (keyObject) => keyObject.export({ format: 'der', type: 'spki' }).subarray(-32)

// A fresh X25519 key: its private key and raw public key.
export function ephemeral() {
  const { privateKey, publicKey } = generateKeyPairSync('x25519')
  return { privateKey, publicKey: raw(publicKey) }
}

const shared = (mine, theirs) => diffieHellman({ privateKey: mine.privateKey, publicKey: createPublicKey({ key: Buffer.concat([SPKI_X25519, theirs]), format: 'der', type: 'spki' }) })

export const commitOf = (rid, signPub, eN) => sha256(Buffer.concat([Buffer.from('localix-sas/1 commit\0'), rid, signPub, eN]))

// T and the code of a transcript.
export function codeOf({ rid, n, noise, name, platform, aPub, commit, eN, eA }, mine, theirs) {
  const t = sha256(Buffer.concat([Buffer.from('localix-sas/1 T\0'), rid, n, noise, aPub, commit, eN, eA, prefixed(Buffer.from(name)), prefixed(Buffer.from(platform))]))
  const okm = Buffer.from(hkdfSync('sha256', shared(mine, theirs), t, Buffer.from('localix-sas/1 code'), 8))
  return { t, code: String(okm.readBigUInt64BE(0) % 1_000_000n).padStart(6, '0') }
}

// The new device: `dev`'s keys, a noise key, its request `rid` and its ephemeral key.
export function newDevice(dev, { name = 'vps', platform = 'linux' } = {}) {
  const rid = randomBytes(16)
  const noise = randomBytes(32)
  const e = ephemeral()
  const commit = commitOf(rid, dev.publicKey, e.publicKey)
  const req = { rid: b64(rid), signPub: b64(dev.publicKey), noisePub: b64(noise), name, platform, commit: b64(commit) }
  return {
    dev,
    rid,
    noise,
    name,
    platform,
    e,
    commit,
    req: JSON.stringify({ enroll: { req } }),
    // The reveal after `acc`, for the log `logId`: the code N shows, and the `rev` frame; it
    // reveals `this.e`, which a case may swap to break the commitment.
    reveal(acc, logId, aPub) {
      const eA = Buffer.from(acc.eph, 'base64url')
      const { t, code } = codeOf({ rid, n: dev.publicKey, noise, name, platform, aPub, commit, eN: this.e.publicKey, eA }, this.e, eA)
      const entryPop = deviceBody(logId, dev, { noise, name, platform }).subarray(-64)
      const rev = { rid: b64(rid), eph: b64(this.e.publicKey), pop: b64(dev.sign(Buffer.concat([Buffer.from('localix-sas/1 pop\0'), t]))), entryPop: b64(entryPop) }
      return { code, frame: JSON.stringify({ enroll: { rev } }) }
    },
  }
}

// A trusted device `a` answering a forwarded `req`: its accept, then, from N's `rev`, whether the
// commitment holds, the code it computes, and the device body it adds to the log.
export function accepter(a, req) {
  const rid = Buffer.from(req.rid, 'base64url')
  const commit = Buffer.from(req.commit, 'base64url')
  const e = ephemeral()
  const sig = a.sign(Buffer.concat([Buffer.from('localix-sas/1 acc\0'), rid, commit, e.publicKey]))
  const acc = { rid: req.rid, signer: a.id, eph: b64(e.publicKey), sig: b64(sig) }
  return {
    acc: JSON.stringify({ enroll: { acc } }),
    check(rev) {
      const eN = Buffer.from(rev.eph, 'base64url')
      const n = Buffer.from(req.signPub, 'base64url')
      if (!commitOf(rid, n, eN).equals(commit)) return { kept: false }
      const noise = Buffer.from(req.noisePub, 'base64url')
      const { code } = codeOf({ rid, n, noise, name: req.name, platform: req.platform, aPub: a.publicKey, commit, eN, eA: e.publicKey }, e, eN)
      const fields = Buffer.concat([n, noise, prefixed(Buffer.from(req.name)), prefixed(Buffer.from(req.platform))])
      return { kept: true, code, body: Buffer.concat([fields, Buffer.from(rev.entryPop, 'base64url')]) }
    },
  }
}

export const cancelFrame = (rid, reason) => JSON.stringify({ enroll: { cancel: { rid, reason } } })
export const doneFrame = (rid, seq) => JSON.stringify({ enroll: { done: { rid, seq } } })
