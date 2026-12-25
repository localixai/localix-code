/**
 * The SDK's transport to the localixd of this computer the page paired with (`browser/pair.ts`):
 * its loopback port's `/v1/local`, `IK` to the key the pairing gave, the SDK's `initialize` as
 * message 1's payload (a paired page carries no trust log), then one sealed frame per message
 * each way (localixd `docs/link.md`, "Opening: IK", "The same stream on this machine"). No relay,
 * ticket or account. A transport is one attempt; its end says why in the kinds a host retries by
 * (`EndKind`): a port nobody answers is `offline`, a key no longer let in is `trust`, and another
 * daemon in the place of the paired one is `protocol`, which ends no pairing.
 */
import type { Transport, TransportListener } from '@localix-ai/localixd-sdk'
import type { EndKind } from '@localix-code/contracts'

import { KEY_MISMATCH, reachLocal } from '../browser/local.ts'
import { openIk } from '../browser/open-ik.ts'
import type { Paired } from '../browser/pair.ts'
import type { Frames } from '../browser/relay.ts'
import type { SealedStream } from '../browser/sealed-stream.ts'
import { sealedStream } from '../browser/sealed-stream.ts'
import { closeKind } from '../core/failure.ts'
import type { Crypto } from '../crypto/port.ts'

/** The daemon's close for a key that is no device there, or one revoked. */
const REFUSED_KEY = 4403
/** How long the daemon's answer to the handshake is waited for. */
const HANDSHAKE_MS = 5_000

/** How an attempt ended, as the SDK's `end` carries it. */
interface PairedEnd {
  readonly kind: EndKind
  readonly detail: string
  readonly retryAfter: null
}

const ended = (kind: EndKind, detail: string): PairedEnd => ({ kind, detail, retryAfter: null })

/** The attempt's failure, thrown on its way to the one end it is told by. */
class Unopened extends Error {
  constructor(readonly end: PairedEnd) {
    super(end.detail)
  }
}

/** Why a handshake closed with `code` ended the attempt. */
function handshakeEnd(code: number | null): PairedEnd {
  if (code === REFUSED_KEY) return ended('trust', 'this computer’s localixd no longer lets it in')
  // The pairing is with the one that is not there now: it holds for when that one is back.
  if (code === KEY_MISMATCH)
    return ended('protocol', 'Another localixd answers on this computer’s port.')
  return ended('transient', `closed ${String(code)} during the handshake`)
}

/** The frames of an attempt after its handshake, and the stream served over them. */
class Attempt {
  private frames: Frames | null = null
  private closing = false
  private said = false

  constructor(
    private readonly crypto: Crypto,
    private readonly target: { readonly address: string; readonly paired: Paired },
    private readonly listener: () => TransportListener | null,
  ) {}

  async open(initialize: string): Promise<SealedStream | null> {
    try {
      return await this.handshake(initialize)
    } catch (error) {
      this.frames?.socket.close(1000)
      this.end(error instanceof Unopened ? error.end : ended('protocol', String(error)))
      return null
    }
  }

  close(): void {
    this.closing = true
    this.frames?.socket.close(1000)
    this.end(ended('closed', 'closed on this side'))
  }

  private end(reason: PairedEnd): void {
    if (this.said) return
    this.said = true
    this.listener()?.end(reason)
  }

  private async handshake(initialize: string): Promise<SealedStream | null> {
    const { crypto } = this
    const { address, paired } = this.target
    const own = await crypto.agreementOf(paired.own)
    const frames = await reachLocal(address)
    if (frames === null)
      throw new Unopened(ended('offline', 'localixd is not running on this computer'))
    this.frames = frames
    // Let go while the port opened: `close` had no socket to close yet.
    if (this.closing) {
      frames.socket.close(1000)
      return null
    }
    const timer = setTimeout(() => frames.socket.close(1000), HANDSHAKE_MS)
    try {
      const remote = paired.machine
      const params = new Uint8Array(0)
      const opened = await openIk(crypto, { frames, own, remote, params, first: initialize })
      const reply = await frames.next()
      if (!(reply instanceof Uint8Array)) throw new Unopened(handshakeEnd(frames.closed()))
      const finished = await opened.awaiting.finish(reply)
      opened.dialled.answered(finished.payload)
      if (this.closing) return null
      return this.serve(frames, { finished, dialled: opened.dialled })
    } finally {
      clearTimeout(timer)
    }
  }

  private serve(
    frames: Frames,
    made: Omit<Parameters<typeof sealedStream>[1], 'frames'>,
  ): SealedStream {
    return sealedStream(
      this.crypto,
      { frames, ...made },
      {
        message: (text) => this.listener()?.message(text),
        ended: (code, reason) =>
          this.end(
            code === REFUSED_KEY
              ? handshakeEnd(code)
              : ended(
                  closeKind({ code, reason, served: true }),
                  `the stream closed ${String(code)} ${reason}`.trim(),
                ),
          ),
      },
    )
  }
}

/** One attempt at the daemon `paired` names, on its `/v1/local` at `address`. */
export function pairedTransport(crypto: Crypto, address: string, paired: Paired): Transport {
  let listener: TransportListener | null = null
  let stream: Promise<SealedStream | null> | null = null
  const attempt = new Attempt(crypto, { address, paired }, () => listener)
  return {
    start: (given) => {
      listener = given
    },
    send: (text) => {
      // The SDK's first message is its `initialize`, which the handshake carries.
      if (stream === null) stream = attempt.open(text)
      else void stream.then((held) => held?.send(text))
    },
    close: () => attempt.close(),
  }
}
