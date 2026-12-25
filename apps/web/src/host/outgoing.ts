/**
 * How much of what was sent on a connection still waits to go, for whoever shows a long message's
 * progress (a file attached): each connection says it as it goes (`leaving`), and is heard by the
 * connection itself, so a file's progress is never another computer's. And that bytes move with no
 * whole message to show for it (`moved`), for whoever asks whether the connection is alive.
 */
import type { relayTransport } from '@localix-code/transport-relay'

type Moved = Parameters<NonNullable<Parameters<typeof relayTransport>[1]['moved']>>[0]
type Transport = ReturnType<typeof relayTransport>

type Hear = (left: number) => void

const hearers = new WeakMap<Transport, Set<Hear>>()
const movedHearers = new WeakMap<Transport, Set<(moved: Moved) => void>>()

/** A connection's word of what waits, and `on`, which ties it to the transport it is of. */
export function outgoing(): {
  readonly leaving: Hear
  readonly moved: (moved: Moved) => void
  readonly on: (of: Transport) => Transport
} {
  const hearing = new Set<Hear>()
  const moving = new Set<(moved: Moved) => void>()
  return {
    leaving: (left) => {
      for (const hear of hearing) hear(left)
    },
    moved: (moved) => {
      for (const hear of moving) hear(moved)
    },
    on: (transport) => {
      movedHearers.set(transport, moving)
      hearers.set(transport, hearing)
      return transport
    },
  }
}

/** Hears that bytes move on `transport`, for as long as it lives. */
export const hearMoved = (transport: Transport, hear: (moved: Moved) => void): void =>
  void movedHearers.get(transport)?.add(hear)

/** Hears what waits on `transport` until the returned call; nothing where it does not say. */
export function hearLeaving(transport: Transport | null, hear: Hear): () => void {
  const hearing = transport === null ? undefined : hearers.get(transport)
  hearing?.add(hear)
  return () => void hearing?.delete(hear)
}
