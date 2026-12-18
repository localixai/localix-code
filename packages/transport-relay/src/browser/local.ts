/**
 * This computer's own port for a page's stream (localixd `docs/link.md`, "The same stream on
 * this machine"): the socket opened at the address under the relay's subprotocol, told opened or
 * failed once; and the machines found not to be this computer, so a later attempt to one of
 * them goes straight through the relay. Nothing is asked of the port before the handshake, so a
 * page learns nothing of a machine it may not reach.
 */
import { SUBPROTOCOL } from '../protocol/admission.ts'
import type { Frames } from './relay.ts'
import { framesOf } from './relay.ts'

/** Where a daemon of this computer takes pages' own streams when no other port is set. */
export const LOCAL_ADDRESS = 'ws://127.0.0.1:7787/v1/local'

/** The close a daemon gives a handshake meant for another machine's key. */
export const KEY_MISMATCH = 4400

/** Machines whose handshake on this computer's port met another machine, for this page's life. */
const elsewhere = new Set<string>()

/** Whether `machine` is worth trying on this computer's port. */
export const worthTrying = (machine: string): boolean => !elsewhere.has(machine)

/** Remembers that `machine` is not the one on this computer's port. */
export const notHere = (machine: string): void => {
  elsewhere.add(machine)
}

/** What a local socket tells once: it opened, or it never will. */
export interface LocalTold {
  readonly opened: () => void
  readonly failed: () => void
}

/** Opens the port: its frames, with `opened` or `failed` told once; none when it cannot start. */
export function openLocal(address: string, told: LocalTold): Frames | null {
  let socket: WebSocket
  try {
    socket = new WebSocket(address, SUBPROTOCOL)
  } catch {
    told.failed()
    return null
  }
  const frames = framesOf(socket)
  let opened = false
  socket.addEventListener(
    'open',
    () => {
      opened = true
      told.opened()
    },
    { once: true },
  )
  socket.addEventListener('close', () => opened || told.failed(), { once: true })
  return frames
}

/** Maximum wait for this computer's own loopback port to accept a WebSocket. */
const LOCAL_CONNECT_MS = 1_500

/** The port opened: its frames once it opened, or null when it never will. */
export function reachLocal(address: string, timeoutMs = LOCAL_CONNECT_MS): Promise<Frames | null> {
  return new Promise((done) => {
    let settled = false
    let frames: Frames | null = null
    const finish = (value: Frames | null): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      done(value)
    }
    const timer = setTimeout(() => {
      frames?.socket.close(1000)
      finish(null)
    }, timeoutMs)
    frames = openLocal(address, {
      opened: () => {
        if (settled) frames?.socket.close(1000)
        else finish(frames)
      },
      failed: () => finish(null),
    })
    if (frames === null) finish(null)
  })
}

/** Whether a daemon's port answers at `address`: opened and closed at once, with nothing sent.
 *  It says nothing of which machine it is; only a handshake says that. */
export async function answersHere(address: string): Promise<boolean> {
  const frames = await reachLocal(address)
  frames?.socket.close(1000)
  return frames !== null
}
