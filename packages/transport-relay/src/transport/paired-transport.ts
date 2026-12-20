/**
 * The SDK's transport to the localixd of this computer the page paired with (`browser/pair.ts`):
 * its loopback port's `/v1/local`, `IK` to the key the pairing pinned, the SDK's `initialize` as
 * message 1's payload (a paired browser carries no trust log), then one sealed frame per message
 * each way (localixd `docs/link.md`, "Opening: IK", "The same stream on this machine"). No relay,
 * ticket or account. A transport is one attempt; its end says why in the kinds a host retries by
 * (`EndKind`): a port nobody answers is `offline`, a key no longer let in is `trust`.
 */
import type { Transport, TransportListener } from '@localix-ai/localixd-sdk'

import type { RelayEnd } from '../browser/connection.ts'
import { KEY_MISMATCH, reachLocal } from '../browser/local.ts'
import type { Paired } from '../browser/paired.ts'
import { pairedKeys } from '../browser/paired.ts'
import type { Frames } from '../browser/relay.ts'
import type { SealedStream } from '../browser/sealed-stream.ts'
import { E2E_FAILED, sealedStream } from '../browser/sealed-stream.ts'
import { Dialled } from '../channels/dialled.ts'
import type { Crypto } from '../crypto/port.ts'
import { IK_HEADER, beginIk, ikPrologue } from '../noise/ik.ts'
import { concat, utf8 } from '../protocol/bytes.ts'

/** The daemon's close for a key that is no device there, or one revoked. */
const REFUSED_KEY = 4403
/** Maximum wait for the local paired daemon's Noise message 2 reply. */
const HANDSHAKE_MS = 5_000

const nextWithin = <T>(wait: Promise<T>, ms: number): Promise<T | null> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([
    wait,
    new Promise<null>((done) => {
      timer = setTimeout(() => done(null), ms)
    }),
  ]).finally(() => clearTimeout(timer))
}

const ended = (kind: RelayEnd['kind'], detail: string): RelayEnd => ({
  kind,
  detail,
  retryAfter: null,
})

/** Why a handshake closed with `code` ended the attempt. */
function handshakeEnd(code: number): RelayEnd {
  if (code === REFUSED_KEY)
    return ended('trust', 'this browser is not paired with this computer’s localixd')
  if (code === KEY_MISMATCH)
    return ended('trust', 'another localixd answers on this computer’s port')
  return ended('transient', `closed ${String(code)} during the handshake`)
}

interface PairedOpening {
  readonly crypto: Crypto
  readonly paired: Paired
  readonly initialize: string
  readonly isClosing: () => boolean
  readonly onFrames: (frames: Frames) => void
  readonly onMessage: (text: string) => void
  readonly end: (reason: RelayEnd) => void
}

async function openPairedStream(ctx: PairedOpening): Promise<SealedStream | null> {
  const { crypto, paired, initialize, isClosing, onFrames, onMessage, end } = ctx
  const keys = await pairedKeys(crypto, paired.address)
  const frames = await reachLocal(paired.address)
  if (frames === null) {
    end(ended('offline', 'localixd is not running on this computer'))
    return null
  }
  onFrames(frames)
  const abortIfClosing = (): boolean => {
    if (!isClosing()) return false
    frames.socket.close(1000)
    end(ended('closed', 'closed on this side'))
    return true
  }
  if (abortIfClosing()) return null
  const start = {
    local: keys.agreement,
    remote: paired.machine,
    ephemeral: await crypto.agreementKey(),
    prologue: ikPrologue(),
  }
  const { dialled, payload } = await Dialled.open(crypto, new Uint8Array(0), utf8(initialize))
  const { first, awaiting } = await beginIk(crypto, start, payload)
  frames.socket.send(concat(Uint8Array.of(IK_HEADER), first).slice())
  const reply = await nextWithin(frames.next(), HANDSHAKE_MS)
  if (abortIfClosing()) return null
  if (reply === null || typeof reply === 'string') {
    frames.socket.close(1000)
    end(handshakeEnd(frames.closed() ?? 0))
    return null
  }
  const finished = await awaiting.finish(reply)
  dialled.answered(finished.payload)
  if (abortIfClosing()) return null
  return sealedStream(
    crypto,
    { frames, finished, dialled },
    {
      message: onMessage,
      ended: (code) =>
        end(
          isClosing()
            ? ended('closed', 'closed on this side')
            : code === E2E_FAILED
              ? ended('protocol', 'a frame did not open')
              : ended('transient', `the stream closed ${String(code)}`),
        ),
    },
  )
}

export function pairedTransport(crypto: Crypto, paired: Paired): Transport {
  let listener: TransportListener | null = null
  let stream: Promise<SealedStream | null> | null = null
  let activeFrames: Frames | null = null
  let closing = false
  let said = false
  const end = (reason: RelayEnd) => {
    if (said) return
    said = true
    listener?.end(reason)
  }
  return {
    start: (given) => {
      listener = given
    },
    send: (text) => {
      if (closing) return
      if (stream === null) {
        stream = openPairedStream({
          crypto,
          paired,
          initialize: text,
          isClosing: () => closing,
          onFrames: (frames) => {
            activeFrames = frames
          },
          onMessage: (message) => listener?.message(message),
          end,
        }).catch((error: unknown) => {
          end(ended('protocol', String(error)))
          return null
        })
        return
      }
      void stream.then((held) => held?.send(text))
    },
    close: () => {
      closing = true
      activeFrames?.socket.close(1000)
      if (stream === null) return end(ended('closed', 'closed on this side'))
      void stream.then((held) => (held === null ? end(ended('closed', '')) : held.close()))
    },
  }
}
