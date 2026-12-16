/**
 * An X25519 key as the page keeps it in IndexedDB. The engine's own handle is not kept: one
 * engine (a Mac's and an iPhone's web view) stores a private X25519 handle and reads it back as
 * nothing, so a device there could never join its account. Every engine keeps an AES handle, so
 * the private half is kept wrapped (PKCS #8 under AES-GCM) beside the handle that wraps it: one
 * form for every engine, no private byte in the clear, and nothing of it readable from the store
 * without the engine. In memory the private half is always a handle that cannot be read out: the
 * pair is extractable only for the moment it is wrapped, and the handle handed on is unwrapped
 * from that. Every X25519 key the page makes is made here, so any of them can be kept.
 */
import type { AgreementKey } from '../crypto/port.ts'
import { CryptoError } from '../crypto/port.ts'

/** What the store holds of an X25519 key. */
export interface KeptAgreement {
  readonly public: Uint8Array
  /** The private half as PKCS #8, sealed under `under` with `iv`. */
  readonly wrapped: Uint8Array
  readonly iv: Uint8Array
  /** The handle that wraps it: AES-GCM, not extractable, kept by every engine. */
  readonly under: CryptoKey
}

const X25519 = { name: 'X25519' } as const
const subtle = (): SubtleCrypto => globalThis.crypto.subtle
const buffer = (bytes: Uint8Array): ArrayBuffer =>
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer

/** Each handle's kept form, while the handle lives: what a store writes for a key it is given. */
const forms = new WeakMap<CryptoKey, KeptAgreement>()

/** The key `kept` holds, its private half a handle that cannot be read out. */
export async function takenAgreement(kept: KeptAgreement): Promise<AgreementKey> {
  const sealed = { name: 'AES-GCM', iv: buffer(kept.iv) }
  const handle = await subtle().unwrapKey(
    'pkcs8',
    buffer(kept.wrapped),
    kept.under,
    sealed,
    X25519,
    false,
    ['deriveBits'],
  )
  forms.set(handle, kept)
  return { private: handle, public: kept.public }
}

/** A fresh X25519 pair and its kept form. */
export async function freshAgreement(): Promise<{
  readonly key: AgreementKey
  readonly kept: KeptAgreement
}> {
  const made = await subtle().generateKey(X25519, true, ['deriveBits'])
  const under = await subtle().generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ])
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12))
  const sealed = { name: 'AES-GCM', iv: buffer(iv) }
  const wrapped = new Uint8Array(await subtle().wrapKey('pkcs8', made.privateKey, under, sealed))
  const open = new Uint8Array(await subtle().exportKey('raw', made.publicKey))
  const kept: KeptAgreement = { public: open, wrapped, iv, under }
  return { key: await takenAgreement(kept), kept }
}

/** The kept form of a key made or taken here; an error for one that was not. */
export function keptOf(key: AgreementKey): KeptAgreement {
  const kept = forms.get(key.private)
  if (kept === undefined) throw new CryptoError('bad_key', 'an X25519 key not made here')
  return kept
}
