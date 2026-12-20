// relay trust vectors: the trust log's recorded vectors (docs/RELAY.md, "Vectors"), rebuilt with
// node:crypto from seeds of 32 equal bytes and checked against the hashes the relay's own tests
// record; then taken by a running relay entry by entry, each answered with the recorded head. The
// enrollment code's vectors are rebuilt the same way: the relay never computes them, the devices
// on both ends must agree on them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPrivateKey, createPublicKey, diffieHellman, hkdfSync } from 'node:crypto'
import { LIMIT, useRelay, device } from '../lib/relay.mjs'
import { KIND, deviceBody, enrollKeyBody, entry, keyId, postLog, renameBody, sha256 } from '../lib/trust.mjs'

const env = useRelay()
const PKCS8_X25519 = Buffer.from('302e020100300506032b656e04220420', 'hex')
const SPKI_X25519 = Buffer.from('302a300506032b656e032100', 'hex')
const LOG = Buffer.alloc(16, 0x0a)
const seed = (n) => Buffer.alloc(32, n)
const hex = (b) => Buffer.from(b).toString('hex')

// The X25519 key of a seed: its private key and its raw public key.
function x25519(n) {
  const privateKey = createPrivateKey({ key: Buffer.concat([PKCS8_X25519, seed(n)]), format: 'der', type: 'pkcs8' })
  return { privateKey, publicKey: createPublicKey(privateKey).export({ format: 'der', type: 'spki' }).subarray(-32) }
}
const raw25519 = (publicKey) => createPublicKey({ key: Buffer.concat([SPKI_X25519, publicKey]), format: 'der', type: 'spki' })

const A = device(seed(0x01))
const B = device(seed(0x02))
const K = device(seed(0x03))
const devA = deviceBody(LOG, A, { noise: x25519(0x11).publicKey, name: 'mac', platform: 'macos' })
const devB = deviceBody(LOG, B, { noise: x25519(0x12).publicKey, name: 'vps', platform: 'linux' })

// The chain of `steps` ([kind, body, signer]) from seq 1.
function chain(steps) {
  let prev = Buffer.alloc(32)
  return steps.map(([kind, body, signer], i) => {
    const made = entry({ logId: LOG, seq: i + 1, prev, kind, signer, body })
    prev = sha256(made.e)
    return made.e
  })
}

const ONE = chain([
  [KIND.genesis, devA, A],
  [KIND.add, devB, A],
  [KIND.rename, renameBody(keyId(B.publicKey), 'box'), A],
  [KIND.remove, keyId(B.publicKey), A],
])
const TWO = chain([
  [KIND.genesis, devA, A],
  [KIND.enrollKey, enrollKeyBody(K.publicKey, 1_767_225_600, 'ci'), A],
  [KIND.add, devB, K],
])

// SHA-256 of each entry's bytes, as the relay's tests record them (crates/relay-domain).
const HASHES = [
  '7dd75034de97ce5ba3e97c5af39f8e3a2d735af96b2b855693af0429d049cd0c',
  '8e1af80c9c01ed93f6649ff46b44ba37094ed4929c1595d241ade9b8d98d6c70',
  '0aaa7de0d84854d54c5a7059207d9fb5b5156cb08fdb9826dd517fa6ce902a77',
  '357bca15a18dd1740414d7162f94e01c995e8590b7e463beeea070744dedc8fc',
  '3e5aa61f4de7e2aefba3df1f0ea3ee2ae7dfecdcb98e2f9cacef2d8072b677fd',
  'bde4b241cdab610b684118cf79a5b1eeded3383c232677c50000d8ee55ca58a0',
]

test('relay trust vectors: the keys, ids and entries rebuild to the recorded bytes', LIMIT, () => {
  assert.equal(hex(A.publicKey), '8a88e3dd7409f195fd52db2d3cba5d72ca6709bf1d94121bf3748801b40f6f5c')
  assert.equal(hex(B.publicKey), '8139770ea87d175f56a35466c34c7ecccb8d8a91b4ee37a25df60f5b8fc9b394')
  assert.equal(hex(K.publicKey), 'ed4928c628d1c2c6eae90338905995612959273a5c63f93636c14614ac8737d1')
  assert.deepEqual([A, B, K].map((d) => hex(keyId(d.publicKey))), ['34750f98bd59fcfc946da45aaabe933b', '6a3803d5f059902a1c6dafbc9ba47292', 'b62e867fa2f33afe62d5d6b1642e1621'])
  assert.equal(A.id, '34750f98bd59fcfc946da45aaabe933b')
  assert.deepEqual([0x11, 0x12, 0x21, 0x22].map((n) => hex(x25519(n).publicKey)), [
    '7b4e909bbe7ffe44c465a220037d608ee35897d31ef972f07f74892cb0f73f13',
    '052a50773ac8d91773f2dc9662e12f0defe915e415b8a1c8e20a5a3d6ab2b843',
    '7d34a4815fa6b982535e60af3bd9b49556816080f1641ff81d2b7c8ae8268a44',
    '0faa684ed28867b97f4a6a2dee5df8ce974e76b7018e3f22a1c4cf2678570f20',
  ])
  assert.deepEqual([...ONE, ...TWO.slice(1)].map((e) => hex(sha256(e))), HASHES)
})

test('relay trust vectors: the enrollment code rebuilds to the recorded commit, T, code, accept and pop', LIMIT, () => {
  const rid = Buffer.alloc(16, 0x0b)
  const [eN, eA] = [x25519(0x21), x25519(0x22)]
  const commit = sha256(Buffer.concat([Buffer.from('localix-sas/1 commit\0'), rid, B.publicKey, eN.publicKey]))
  const name = (s) => Buffer.concat([Buffer.from([0, s.length]), Buffer.from(s)])
  const t = sha256(Buffer.concat([Buffer.from('localix-sas/1 T\0'), rid, B.publicKey, x25519(0x12).publicKey, A.publicKey, commit, eN.publicKey, eA.publicKey, name('vps'), name('linux')]))
  const shared = diffieHellman({ privateKey: eN.privateKey, publicKey: raw25519(eA.publicKey) })
  const code = Buffer.from(hkdfSync('sha256', shared, t, Buffer.from('localix-sas/1 code'), 8)).readBigUInt64BE(0) % 1_000_000n
  assert.equal(hex(commit), '6f6be184ae63408c41fbefbab69cbb79a71afd503013692a4b0937b5c4dac34e')
  assert.equal(hex(t), '7a69a129f2185f8af289e794daf7298913b0f9cea8d0f36b3058c45b198e302d')
  assert.equal(String(code).padStart(6, '0'), '659230')
  const acc = A.sign(Buffer.concat([Buffer.from('localix-sas/1 acc\0'), rid, commit, eA.publicKey]))
  assert.equal(hex(acc), '24aec2286ee57ade6136a3bb505a7af021a12dd7e65ba394982c6e56faccdd1293c422dc2d525185d51c7b43559af922f1aa33692cc9651165761ae1d741f206')
  const pop = B.sign(Buffer.concat([Buffer.from('localix-sas/1 pop\0'), t]))
  assert.equal(hex(pop), 'b41f7677e388a9c3034c95ce9b47c2a8fe93a636e5175905a7c60027fa7eee8375d066cbc6ded93b0235ddf8f805815e962caeda6838f9e6c9878cc29a45c502')
})

test('relay trust vectors: a relay takes chain 1 to 3 with the recorded heads, and chain 4 up to its expired key', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  for (const [i, bytes] of ONE.entries()) {
    const r = await postLog(e, access, bytes)
    assert.deepEqual([r.status, r.json], [201, { seq: i + 1, head: HASHES[i] }])
  }
  const other = (await e.token()).access
  for (const [i, bytes] of TWO.slice(0, 2).entries()) {
    assert.equal((await postLog(e, other, bytes)).status, 201, `chain 4 entry ${i + 1}`)
  }
  // The vector's key expired at 2026-01-01T00:00:00Z: a relay past that answers `expired`.
  assert.ok(Date.now() / 1000 >= 1_767_225_600)
  const expired = await postLog(e, other, TWO[2])
  assert.deepEqual([expired.status, expired.json.error], [400, 'expired'])
})
