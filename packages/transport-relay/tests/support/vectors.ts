/**
 * The daemon's interop vectors (`localixd/crates/e2e/tests/fixtures/interop.json`, read from
 * there, never copied) run against a `Crypto`: the same function under Bun and, bundled, in every
 * browser engine (`apps/web/tests/e2e/crypto-engines.e2e.test.ts`). Each group says what failed,
 * so the result compares across engines. Fixed keys are made here, by importing the vectors'
 * secrets: the package itself can only make fresh ones.
 */
import vectors from '../../../../localixd/crates/e2e/tests/fixtures/interop.json' with { type: 'json' }

import type { AgreementKey, Crypto } from '../../src/crypto/port.ts'
import { CryptoError } from '../../src/crypto/port.ts'
import { base64url, hex, unhex, utf8 } from '../../src/protocol/bytes.ts'
import { CipherState } from '../../src/noise/cipher.ts'
import { DEFAULT_OPTIONS, FrameError, Opener, Sealer } from '../../src/noise/frames.ts'
import {
  deviceId,
  fingerprint,
  pairingCode,
  pairingKeys,
  proofMessage,
} from '../../src/protocol/identity.ts'

/** A vector's hex as bytes WebCrypto takes as they are. */
const bytes = (text: string): Uint8Array<ArrayBuffer> => {
  const read = unhex(text)
  if (read === null) throw new Error(`not hex: ${text}`)
  return read.slice()
}

/** An X25519 key pair from a vector's secret: test-only, by JWK import. */
async function fixedAgreementKey(secret: Uint8Array, publicKey: Uint8Array): Promise<AgreementKey> {
  const jwk = { kty: 'OKP', crv: 'X25519', d: base64url(secret), x: base64url(publicKey) }
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'X25519' }, false, ['deriveBits'])
  return { private: key, public: publicKey }
}

/** X25519's base point, `u = 9`: a secret's public key is the secret agreed with it. */
const BASE = Uint8Array.from({ length: 32 }, (_, at) => (at === 0 ? 9 : 0))

type Group = (engine: Crypto, facts: Facts) => Promise<string[]>

/** What an engine was found to do where the vectors allow two ways. */
export interface Facts {
  deterministicEd25519?: boolean
}

const checkIdentities = async (engine: Crypto): Promise<string[]> => {
  const out: string[] = []
  for (const one of vectors.identities) {
    const key = await fixedAgreementKey(bytes(one.secret), bytes(one.public))
    const derived = hex(await engine.agree(key, BASE))
    if (derived !== one.public) out.push(`${one.secret}: public ${derived}`)
    const print = await fingerprint(engine, bytes(one.public))
    if (print !== one.fingerprint) out.push(`${one.public}: fingerprint ${print}`)
  }
  return out
}

const checkLowOrder = async (engine: Crypto): Promise<string[]> => {
  const own = await engine.agreementKey()
  try {
    await engine.agree(own, new Uint8Array(32))
    return ['the all-zero key was agreed with']
  } catch (error) {
    return error instanceof CryptoError && error.fault === 'bad_key'
      ? []
      : [`refused as ${String(error)}`]
  }
}

const checkCodes = async (engine: Crypto): Promise<string[]> => {
  const out: string[] = []
  for (const one of vectors.codes.parsed) {
    const read = pairingCode(one.text)
    if (read !== one.code) out.push(`${JSON.stringify(one.text)} read as ${read}`)
  }
  for (const one of vectors.codes.keys) {
    const keys = await pairingKeys(engine, one.code)
    if (hex(keys.nameplate) !== one.nameplate || hex(keys.psk) !== one.psk)
      out.push(`${one.code}: keys`)
  }
  return out
}

const checkProof = async (engine: Crypto, facts: Facts): Promise<string[]> => {
  const proof = vectors.proof
  const message = proofMessage(
    proof.origin,
    bytes(proof.challenge),
    await engine.sha256(utf8(proof.token)),
  )
  const out = hex(message) === proof.message ? [] : [`message ${hex(message)}`]
  const key = await crypto.subtle.importKey(
    'pkcs8',
    bytes(proof.pkcs8),
    { name: 'Ed25519' },
    false,
    ['sign'],
  )
  const signature = await engine.sign({ private: key, public: bytes(proof.public) }, message)
  // RFC 8032's signature is deterministic, and most engines make the vector's bytes; one
  // engine adds randomness, which every verifier, the relay's strict one too, accepts. The
  // signature must then verify; whether it is the vector's is a fact of the engine.
  facts.deterministicEd25519 = hex(signature) === proof.signature
  if (!facts.deterministicEd25519) {
    const verifier = await crypto.subtle.importKey(
      'raw',
      bytes(proof.public),
      { name: 'Ed25519' },
      false,
      ['verify'],
    )
    const holds = await crypto.subtle.verify(
      'Ed25519',
      verifier,
      signature.slice(),
      message.slice(),
    )
    if (!holds) out.push(`signature ${hex(signature)} does not verify`)
  }
  if ((await deviceId(engine, bytes(proof.public))) !== proof.device) out.push('device id')
  return out
}

const checkRekey = async (engine: Crypto): Promise<string[]> => {
  const key = bytes(vectors.rekey.key)
  const options = { ...DEFAULT_OPTIONS, rekeyEvery: BigInt(vectors.rekey.every) }
  const sealer = new Sealer(engine, new CipherState(engine, key), options)
  const opener = new Opener(engine, new CipherState(engine, key), options)
  const out: string[] = []
  for (const [at, frame] of vectors.rekey.frames.entries()) {
    const text = utf8(`message ${at}`)
    const sealed = hex(await sealer.seal(text))
    if (sealed !== frame) out.push(`frame ${at}: sealed ${sealed}`)
    const opened = await opener.open(bytes(frame))
    if (hex(opened) !== hex(text)) out.push(`frame ${at}: opened ${hex(opened)}`)
  }
  return out
}

const checkDecode = async (engine: Crypto): Promise<string[]> => {
  const key = bytes(vectors.decode.key)
  const out: string[] = []
  for (const one of vectors.decode.cases) {
    const sealed = hex(await new CipherState(engine, key).encrypt(bytes(one.plaintext)))
    if (sealed !== one.frame) out.push(`${one.name}: sealed ${sealed}`)
    const options = { ...DEFAULT_OPTIONS, maxBodyBytes: one.limit }
    const opener = new Opener(engine, new CipherState(engine, key), options)
    const got = await opener.open(bytes(one.frame)).then(
      (body) => ({ body: hex(body) }),
      (error: unknown) => ({
        reason: error instanceof FrameError ? error.fault : String(error),
      }),
    )
    const want = 'body' in one ? { body: one.body } : { reason: one.reason }
    if (JSON.stringify(got) !== JSON.stringify(want)) {
      out.push(`${one.name}: ${JSON.stringify(got)}, recorded ${JSON.stringify(want)}`)
    }
  }
  return out
}

/** Each group's failures (none when it holds), and the engine's facts. */
export async function runVectors(
  engine: Crypto,
): Promise<{ results: Record<string, string[]>; facts: Facts }> {
  const facts: Facts = {}
  const groups: Record<string, Group> = {
    identities: checkIdentities,
    low_order: checkLowOrder,
    codes: checkCodes,
    proof: checkProof,
    rekey: checkRekey,
    decode: checkDecode,
  }
  const results: Record<string, string[]> = {}
  for (const [name, group] of Object.entries(groups)) {
    results[name] = await group(engine, facts).catch((error: unknown) => [`threw ${String(error)}`])
  }
  return { results, facts }
}
