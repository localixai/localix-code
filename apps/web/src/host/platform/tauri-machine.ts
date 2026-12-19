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
type Said =
  | { readonly text: string }
  | { readonly end: string | { readonly clean: boolean; readonly words: string } }

/** Open native socket ids held by this page so reload/unload closes them cleanly. */
const openIds = new Set<number>()
let unloadingHooked = false

function ensurePageHideClose(): void {
  if (unloadingHooked || typeof window === 'undefined') return
  unloadingHooked = true
  window.addEventListener('pagehide', () => {
    for (const id of openIds) {
      void invoke('machine_close', { id }).catch(() => undefined)
    }
    openIds.clear()
  })
}

/** Hands what `said` carries to `listener`; whether the connection goes on. */
function hand(listener: TransportListener, said: Said): boolean {
  if ('text' in said) {
    listener.message(said.text)
    return true
  }
  const end = typeof said.end === 'string' ? { clean: false, words: said.end } : said.end
  listener.end(end)
  return false
}

/** A new connection to this Mac's localixd, its `serve` started when none answers; or through
 *  it to `machine`, another machine of the account by its device id. */
export async function thisMachineTransport(machine: string | null): Promise<Transport> {
  ensurePageHideClose()
  const held: Said[] = []
  let listener: TransportListener | null = null
  let open = true
  let ended = false
  let id: number | null = null
  const page = new Channel<Said>((said) => {
    if (!open) return
    if ('end' in said) {
      ended = true
      if (id !== null) openIds.delete(id)
    }
    if (listener === null) held.push(said)
    else open = hand(listener, said)
  })
  id = await invoke<number>('machine_open', { page, machine })
  if (open && !ended) openIds.add(id)
  const openedId = id
  return {
    send: (text) =>
      void invoke('machine_send', { id: openedId, text }).catch((error: unknown) => {
        openIds.delete(openedId)
        if (open && listener !== null) open = hand(listener, { end: String(error) })
      }),
    start: (heard) => {
      listener = heard
      for (const said of held.splice(0)) {
        if (!open) break
        open = hand(heard, said)
        if (!open) openIds.delete(openedId)
      }
    },
    close: () => {
      if (!open) return
      open = false
      openIds.delete(openedId)
      void invoke('machine_close', { id: openedId }).catch(() => undefined)
      listener?.end({ clean: true, words: 'closed by the app' })
    },
  }
}

/** This Mac's home folder, where its projects are looked for first. */
export const thisMachineHome = (): Promise<string | null> => invoke<string | null>('machine_home')
