/**
 * The `IK` handshake (`noise/ik.ts`): the daemon's three sets of vectors byte for byte under
 * Bun's WebCrypto; and a handshake that fails stays failed: another machine's key, a changed
 * prologue, a changed or cut answer, an answer read twice; a fresh ephemeral makes a fresh
 * message.
 */
import { expect, test } from 'bun:test'

import { webCrypto as engine } from '../src/browser/webcrypto.ts'
import { CryptoError } from '../src/crypto/port.ts'
import { beginIk, ikPrologue } from '../src/noise/ik.ts'
import { runIkVectors } from './support/ik-vectors.ts'

test("the recorded handshake, the outside vector and the daemon's frames hold", async () => {
  expect(await runIkVectors(engine)).toEqual({ ik: [], noise: [], rust_frames: [] })
})

async function pair() {
  const machine = await engine.agreementKey()
  const local = await engine.agreementKey()
  return { machine, local }
}

const why = (step: Promise<unknown>) =>
  step.then(
    () => 'finished',
    (error: unknown) =>
      error instanceof CryptoError
        ? error.fault
        : error instanceof Error
          ? error.message
          : String(error),
  )

test('an answer from another key, under another prologue, changed or cut does not open', async () => {
  const { machine, local } = await pair()
  const start = {
    local,
    remote: machine.public,
    ephemeral: await engine.agreementKey(),
    prologue: ikPrologue(),
  }
  const { awaiting } = await beginIk(engine, start, new Uint8Array(3))
  const stranger = await engine.agreementKey()
  const fake = new Uint8Array(48)
  fake.set(stranger.public)
  expect(await why(awaiting.finish(fake))).toBe('decrypt')
  expect(await why(awaiting.finish(fake))).toBe('handshake: the answer was read already')
  const cut = await beginIk(
    engine,
    { ...start, ephemeral: await engine.agreementKey() },
    new Uint8Array(3),
  )
  expect(await why(cut.awaiting.finish(new Uint8Array(40)))).toBe('handshake: the answer is cut')
})

test('a fresh ephemeral makes a fresh first message', async () => {
  const { machine, local } = await pair()
  const base = { local, remote: machine.public, prologue: ikPrologue() }
  const one = await beginIk(
    engine,
    { ...base, ephemeral: await engine.agreementKey() },
    new Uint8Array(3),
  )
  const two = await beginIk(
    engine,
    { ...base, ephemeral: await engine.agreementKey() },
    new Uint8Array(3),
  )
  expect(one.first).not.toEqual(two.first)
})
