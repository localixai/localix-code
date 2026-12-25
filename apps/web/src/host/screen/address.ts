/**
 * A screen's address on this computer (TERM-183): the one-use WebSocket localixd opened for it
 * (`_ai.localix/screens/open`), as the same kind of way a connection's byte stream is.
 */
import type { ScreenWay, WayEnd } from '@localix-code/runtime'
import { sentence } from '@localix-code/runtime'

type Stream = Extract<ScreenWay, { stream: unknown }>['stream']

const PROTOCOL = 'localix-screen.v1'
/** localixd's close codes: the screen ended, and nothing was shown, why. */
const ENDED = 1000
const NOT_SHOWN = 4502

const endOf = ({ code, reason }: Pick<CloseEvent, 'code' | 'reason'>): WayEnd => {
  const over: Readonly<Record<number, WayEnd>> = {
    [ENDED]: { over: null },
    [NOT_SHOWN]: { over: sentence(reason) },
  }
  return over[code] ?? { lost: true }
}

const nothing = (): void => undefined

/** Opens `address`; what is said before it stands waits. */
export const atAddress =
  (address: string): Stream =>
  (heard) => {
    const socket = new WebSocket(address, PROTOCOL)
    socket.binaryType = 'arraybuffer'
    const early: Uint8Array[] = []
    const send = (bytes: Uint8Array) => socket.send(bytes as Uint8Array<ArrayBuffer>)
    socket.addEventListener('open', () => early.splice(0).forEach(send))
    // The loopback's own buffers hold the device back: nothing is to be let on.
    socket.addEventListener('message', ({ data }) =>
      heard.bytes(new Uint8Array(data as ArrayBuffer), nothing),
    )
    socket.addEventListener('close', (closed) => heard.ended(endOf(closed)))
    return {
      send: (bytes) => {
        if (socket.readyState === WebSocket.CONNECTING) early.push(bytes)
        else if (socket.readyState === WebSocket.OPEN) send(bytes)
      },
      close: () => socket.close(),
    }
  }
