/**
 * The `IK` handshake against the daemon's vectors, read from localixd (never copied): the recorded
 * `interop.json` handshake and its frames, the outside Noise vector for `IK`
 * (`noise-vectors.json`), and the frames the daemon's own crate sealed after the recorded handshake
 * (`rust-frames.json`). One runner for Bun and every browser engine; each group lists what failed.
 * Fixed keys are made here from the vectors' secrets: the package itself makes only fresh ones.
 */
import interop from '../../../../localixd/crates/e2e/tests/fixtures/interop.json' with { type: 'json' }
import noise from '../../../../localixd/crates/e2e/tests/fixtures/noise-vectors.json' with { type: 'json' }
import rust from '../../../../localixd/crates/e2e/tests/fixtures/rust-frames.json' with { type: 'json' }

import type { Crypto } from '../../src/crypto/port.ts'
import { Opener, Sealer } from '../../src/noise/frames.ts'
import type { Finished } from '../../src/noise/ik.ts'
import { beginIk, ikPrologue } from '../../src/noise/ik.ts'
import { hex, unhex, utf8 } from '../../src/protocol/bytes.ts'
import { seed, seededAgreementKey } from './seeded.ts'

const bytes = (text: string): Uint8Array => unhex(text) ?? new Uint8Array()

/** A frame's body as the vectors make it (`crates/e2e/tests/support/shared.rs`, `body`). */
export function body(n: number, compressible: boolean, from: number): Uint8Array {
  if (compressible) {
    const line = utf8(`{"jsonrpc":"2.0","method":"session/update","params":{"n":${from}}} `)
    return Uint8Array.from({ length: n }, (_, at) => line[at % line.length] ?? 0)
  }
  let state = (from | 1) >>> 0
  return Uint8Array.from({ length: n }, () => {
    state = (state ^ (state << 13)) >>> 0
    state = (state ^ (state >>> 17)) >>> 0
    state = (state ^ (state << 5)) >>> 0
    return state & 255
  })
}

/** The recorded `IK` handshake, twice: the page's session, and a mirror whose ciphers open what
 *  the page seals (the same keys, from the same counters). */
async function recorded(engine: Crypto, out: string[]): Promise<[Finished, Finished]> {
  const { keys, ik } = interop
  if (hex(ikPrologue()) !== ik.prologue) out.push('prologue')
  const machine = (await seededAgreementKey(seed(keys.daemon.slice(0, 2)))).public
  const run = async () => {
    const local = await seededAgreementKey(seed(keys.browser.slice(0, 2)))
    const ephemeral = await seededAgreementKey(seed(keys.browserE.slice(0, 2)))
    const [one, two] = ik.messages
    const { first, awaiting } = await beginIk(
      engine,
      { local, remote: machine, ephemeral, prologue: ikPrologue() },
      bytes(one?.payload ?? ''),
    )
    if (hex(first) !== one?.ciphertext) out.push(`message 1 ${hex(first).slice(0, 32)}…`)
    const finished = await awaiting.finish(bytes(two?.ciphertext ?? ''))
    if (hex(finished.payload) !== two?.payload) out.push('message 2 payload')
    if (hex(finished.hash) !== ik.handshake_hash) out.push(`handshake hash ${hex(finished.hash)}`)
    return finished
  }
  return [await run(), await run()]
}

type Frame = { from: string; n: number; compressible: boolean; seed: number; frame: string }

/** Each recorded frame opens on its side; ours seal to the same bytes uncompressed, and open. */
async function frames(engine: Crypto, list: readonly Frame[], sealing: boolean): Promise<string[]> {
  const out: string[] = []
  const [page, mirror] = await recorded(engine, out)
  const fromPage = new Opener(engine, mirror.send)
  const fromMachine = new Opener(engine, page.receive)
  const sealer = new Sealer(engine, page.send)
  const ownOpener = new Opener(engine, (await recorded(engine, [])).at(1)?.send ?? mirror.send)
  for (const one of list) {
    const expected = body(one.n, one.compressible, one.seed)
    const opener = one.from === 'browser' ? fromPage : fromMachine
    const opened = await opener.open(bytes(one.frame)).catch((error: unknown) => String(error))
    if (typeof opened === 'string' || hex(opened) !== hex(expected))
      out.push(`${one.from} ${one.n}: opened ${String(opened).slice(0, 40)}`)
    if (!sealing || one.from !== 'browser') continue
    const ours = await sealer.seal(expected)
    if (ours.length === 1 + one.n + 16 && hex(ours) !== one.frame)
      out.push(`browser ${one.n}: sealed otherwise`)
    if (hex(await ownOpener.open(ours)) !== hex(expected))
      out.push(`browser ${one.n}: ours does not open`)
  }
  return out
}

/** The outside `IK` vector: both handshake messages and the transport each way. */
async function outside(engine: Crypto): Promise<string[]> {
  const vector = noise.vectors.find((one) => one.protocol_name === 'Noise_IK_25519_AESGCM_SHA256')
  if (!vector) return ['no IK vector']
  const out: string[] = []
  const local = await seededAgreementKey(bytes(vector.init_static))
  const ephemeral = await seededAgreementKey(bytes(vector.init_ephemeral))
  const [one, two, ...transport] = vector.messages
  const start = {
    local,
    remote: bytes(vector.init_remote_static ?? ''),
    ephemeral,
    prologue: bytes(vector.init_prologue),
  }
  const { first, awaiting } = await beginIk(engine, start, bytes(one?.payload ?? ''))
  if (hex(first) !== one?.ciphertext) out.push('message 1')
  const finished = await awaiting.finish(bytes(two?.ciphertext ?? ''))
  if (hex(finished.payload) !== two?.payload) out.push('message 2')
  if (hex(finished.hash) !== vector.handshake_hash) out.push('handshake hash')
  return [...out, ...(await transported(finished, transport))]
}

/** The vector's transport messages after the handshake, alternating from the initiator. */
async function transported(
  finished: Finished,
  messages: readonly { payload: string; ciphertext: string }[],
): Promise<string[]> {
  const out: string[] = []
  for (const [at, message] of messages.entries()) {
    const fromInitiator = at % 2 === 0
    const got = fromInitiator
      ? hex(await finished.send.encrypt(bytes(message.payload)))
      : hex(await finished.receive.decrypt(bytes(message.ciphertext)))
    if (got !== (fromInitiator ? message.ciphertext : message.payload))
      out.push(`transport ${at + 2}`)
  }
  return out
}

export async function runIkVectors(engine: Crypto): Promise<Record<string, string[]>> {
  const groups: Record<string, () => Promise<string[]>> = {
    ik: () => frames(engine, interop.ik.frames, true),
    noise: () => outside(engine),
    rust_frames: () => frames(engine, rust.frames, false),
  }
  const results: Record<string, string[]> = {}
  for (const [name, group] of Object.entries(groups)) {
    results[name] = await group().catch((error: unknown) => [`threw ${String(error)}`])
  }
  return results
}
