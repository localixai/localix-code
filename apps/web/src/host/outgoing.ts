/**
 * How much of what was sent on a connection still waits to go, for whoever shows a long message's
 * progress (a file attached): each connection says it as it goes (`leaving`), and is heard by the
 * connection itself, so a file's progress is never another computer's.
 */
import type { relayTransport } from '@localix-code/transport-relay'

type Transport = ReturnType<typeof relayTransport>

type Hear = (left: number) => void

const hearers = new WeakMap<Transport, Set<Hear>>()

/** A connection's word of what waits, and `on`, which ties it to the transport it is of. */
export function outgoing(): { readonly leaving: Hear; readonly on: (of: Transport) => Transport } {
  const hearing = new Set<Hear>()
  return {
    leaving: (left) => {
      for (const hear of hearing) hear(left)
    },
    on: (transport) => {
      hearers.set(transport, hearing)
      return transport
    },
  }
}

/** Hears what waits on `transport` until the returned call; nothing where it does not say. */
export function hearLeaving(transport: Transport | null, hear: Hear): () => void {
  const hearing = transport === null ? undefined : hearers.get(transport)
  hearing?.add(hear)
  return () => void hearing?.delete(hear)
}
