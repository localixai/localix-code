/**
 * The `XXpsk3` pairing (`noise/xxpsk3.ts`): the daemon's recorded pairing byte for byte (its
 * header, the three messages, the handshake hash, the machine's static key) and the frames sealed
 * after it opening on each side; a wrong code's answer does not open, and each step is taken once.
 */
import interop from '../../../localixd/crates/e2e/tests/fixtures/interop.json' with { type: 'json' }
import { expect, test } from 'bun:test'

import { webCrypto as engine } from '../src/browser/webcrypto.ts'
import { Opener } from '../src/noise/frames.ts'
import { beginPair, pairHeader, pairPrologue } from '../src/noise/xxpsk3.ts'
import { hex, unhex } from '../src/protocol/bytes.ts'
import { pairingKeys } from '../src/protocol/identity.ts'
import { body } from './support/ik-vectors.ts'
import { seed, seededAgreementKey } from './support/seeded.ts'

const bytes = (text: string): Uint8Array => unhex(text) ?? new Uint8Array()
const { keys, xxpsk3 } = interop

async function recorded() {
  const { nameplate, psk } = await pairingKeys(engine, xxpsk3.code)
  const local = await seededAgreementKey(seed(keys.browser.slice(0, 2)))
  const ephemeral = await seededAgreementKey(seed(keys.browserE.slice(0, 2)))
  const start = { local, ephemeral, psk, prologue: pairPrologue(nameplate) }
  const { first, awaiting } = await beginPair(engine, start)
  const [one, two, three] = xxpsk3.messages
  const answered = await awaiting.answer(bytes(two?.ciphertext ?? ''))
  const made = await answered.third(bytes(three?.payload ?? ''))
  return { nameplate, first, answered, made, one, three }
}

test("the daemon's recorded pairing holds byte for byte", async () => {
  const { nameplate, first, answered, made, one, three } = await recorded()
  expect(hex(pairHeader(nameplate))).toBe(xxpsk3.header)
  expect(hex(first)).toBe(one?.ciphertext ?? '')
  const machine = await seededAgreementKey(seed(keys.daemon.slice(0, 2)))
  expect(hex(answered.machine)).toBe(hex(machine.public))
  expect(hex(made.third)).toBe(three?.ciphertext ?? '')
  expect(hex(made.finished.hash)).toBe(xxpsk3.handshake_hash)
})

test('the frames sealed after the pairing open on their side', async () => {
  const page = (await recorded()).made.finished
  const mirror = (await recorded()).made.finished
  const fromMachine = new Opener(engine, page.receive)
  const fromPage = new Opener(engine, mirror.send)
  for (const frame of xxpsk3.frames) {
    const opener = frame.from === 'browser' ? fromPage : fromMachine
    const opened = await opener.open(bytes(frame.frame))
    expect(hex(opened)).toBe(hex(body(frame.n, frame.compressible, frame.seed)))
  }
})

test("another code's message 3 is not the one the machine opens, and no step is taken twice", async () => {
  // A wrong code is seen only at message 3: the pre-shared key is mixed in last.
  const other = await pairingKeys(engine, '0000-0000-0000')
  const start = {
    local: await seededAgreementKey(seed(keys.browser.slice(0, 2))),
    ephemeral: await seededAgreementKey(seed(keys.browserE.slice(0, 2))),
    psk: other.psk,
    prologue: pairPrologue((await pairingKeys(engine, xxpsk3.code)).nameplate),
  }
  const { awaiting } = await beginPair(engine, start)
  const [, two, three] = xxpsk3.messages
  const reply = bytes(two?.ciphertext ?? '')
  const answered = await awaiting.answer(reply)
  const made = await answered.third(bytes(three?.payload ?? ''))
  expect(hex(made.third)).not.toBe(three?.ciphertext ?? '')
  expect(awaiting.answer(reply)).rejects.toThrow('the answer was read already')
  expect(answered.third(new Uint8Array())).rejects.toThrow('message 3 was made already')
  const cut = await beginPair(engine, { ...start, ephemeral: await engine.agreementKey() })
  expect(cut.awaiting.answer(new Uint8Array(40))).rejects.toThrow('the answer is cut')
  expect(() => pairHeader(new Uint8Array(3))).toThrow('a nameplate is 16 bytes')
})
