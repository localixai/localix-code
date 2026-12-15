/**
 * This Mac as a machine of the page (`this-machine`): the shell carries the page's messages to
 * this Mac's localixd over its socket as the `local` device (`src-tauri`, macOS's `machine.rs`).
 * The one owner of the framing on the page's side: one JSON-RPC message is one `machine_send`
 * one way and one channel message (`{ text }`) the other; `{ end }` says the connection is gone.
 * What arrives before the connection is started is held and handed over in order.
 */
import { Channel, invoke } from '@tauri-apps/api/core'

import type { Transport } from './port.ts'

type TransportListener = Parameters<Transport['start']>[0]

/** What the shell sends on a connection's channel. */
type Said = { readonly text: string } | { readonly end: string }

/** Hands what `said` carries to `listener`; whether the connection goes on. */
function hand(listener: TransportListener, said: Said): boolean {
  if ('text' in said) {
    listener.message(said.text)
    return true
  }
  listener.end(new Error(said.end))
  return false
}

/** A new connection to this Mac's localixd, its `serve` started when none answers; or through
 *  it to `machine`, another machine of the account by its device id. */
export async function thisMachineTransport(machine: string | null): Promise<Transport> {
  const held: Said[] = []
  let listener: TransportListener | null = null
  let open = true
  const page = new Channel<Said>((said) => {
    if (!open) return
    if (listener === null) held.push(said)
    else open = hand(listener, said)
  })
  const id = await invoke<number>('machine_open', { page, machine })
  return {
    send: (text) =>
      void invoke('machine_send', { id, text }).catch((error: unknown) => {
        if (open && listener !== null) open = hand(listener, { end: String(error) })
      }),
    start: (heard) => {
      listener = heard
      for (const said of held.splice(0)) if (open) open = hand(heard, said)
    },
    close: () => {
      if (!open) return
      open = false
      void invoke('machine_close', { id })
      listener?.end()
    },
  }
}

/** This Mac's home folder, where its projects are looked for first. */
export const thisMachineHome = (): Promise<string | null> => invoke<string | null>('machine_home')
