/**
 * This device's own loopback over the shell (Android's `ports.rs`, the capability `loopback`): the
 * page listens on a port and is handed each connection made to it. What is written to one goes in
 * order, each write after the one before it was taken. Bytes cross as base64: Android's web view
 * hands the shell only text.
 */
import { Channel, invoke } from '@tauri-apps/api/core'

import type { ConnHeard, Loopback, LoopbackConn } from '../far-ports.ts'

interface Told {
  readonly conn: number
  readonly kind: 'opened' | 'read' | 'ended' | 'gone'
  readonly data?: string
}

/** How much of the bytes `String.fromCharCode` is given at once: its arguments are the stack's. */
const PART = 8192

function toText(bytes: Uint8Array): string {
  let text = ''
  for (let at = 0; at < bytes.length; at += PART)
    text += String.fromCharCode(...bytes.subarray(at, at + PART))
  return btoa(text)
}

const toBytes = (text: string): Uint8Array =>
  Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))

export function tauriLoopback(warn: (text: string) => void): Loopback {
  const quiet = (command: string, args: Record<string, unknown>) =>
    void invoke(command, args).catch((error: unknown) => warn(`${command}: ${String(error)}`))
  const connOf = (conn: number): LoopbackConn => {
    let last: Promise<unknown> = Promise.resolve()
    const after = (run: () => void) => {
      last = last.then(run, run)
    }
    return {
      write: (bytes) => {
        const written = last.then(() => invoke('port_write', { conn, data: toText(bytes) }))
        last = written.catch(() => undefined)
        return written.then(() => undefined)
      },
      end: () => after(() => quiet('port_end', { conn })),
      drop: () => after(() => quiet('port_drop', { conn })),
      took: (bytes) => quiet('port_took', { conn, bytes }),
    }
  }
  return {
    listen: async (key, port, opened) => {
      const conns = new Map<number, ConnHeard>()
      const hears: { readonly [K in Told['kind']]: (told: Told) => void } = {
        opened: ({ conn }) => void conns.set(conn, opened(connOf(conn))),
        read: ({ conn, data }) => conns.get(conn)?.bytes(toBytes(data ?? '')),
        ended: ({ conn }) => conns.get(conn)?.ended(),
        gone: ({ conn }) => {
          const one = conns.get(conn)
          conns.delete(conn)
          one?.gone()
        },
      }
      const heard = new Channel<Told>((told) => hears[told.kind](told))
      const at = await invoke<number>('port_listen', { key, port, heard })
      return { at, stop: () => quiet('port_stop', { key }) }
    },
  }
}
