/**
 * Which screen the plugin's page shows: the pairing with this computer's localixd until there is
 * one, then the chat. A plugin that localixd stops letting in goes back to the pairing, which says
 * so. The pairing it had stays kept: a device past its day may be let in again, and a refusal comes
 * before the machine has proved its key, so whoever holds the port could send one. Opened again,
 * the plugin tries it, and a new pairing takes its place.
 */
import type { ReactElement } from 'react'

import type { KeptPairing } from '../bridge.ts'
import type { Chat, ChatParts } from './chat.ts'
import { openChat } from './chat.ts'
import { ChatScreen } from './chat-screen.tsx'
import { keptOf } from './kept-pairing.ts'
import { PairScreen } from './pair-screen.tsx'
import type { PluginPort, Told } from './plugin-port.ts'
import type { Why } from './words.ts'

type Start = Extract<Told, { readonly type: 'start' }>

export type Hearing = { readonly [K in Told['type']]: (m: Extract<Told, { type: K }>) => void }

/** Draws what the plugin's other half says it kept: the chat, opened by `open`, or the pairing
 *  before it. */
export function screens(
  plugin: PluginPort,
  draw: (screen: ReactElement) => void,
  open: (parts: ChatParts) => Chat = openChat,
): Hearing {
  let chat: Chat | null = null

  function pair(address: string, why: Why): void {
    draw(
      <PairScreen
        key={why}
        why={why}
        address={address}
        browse={(url) => plugin.post({ type: 'browse', url })}
        paired={(pairing) => {
          plugin.post({ type: 'keep', kept: { pairing: keptOf(pairing) } })
          // The other half says again how things stand, now with the pairing: the one way in.
          plugin.post({ type: 'ready' })
        }}
      />,
    )
  }

  function talk(start: Start, pairing: KeptPairing): void {
    const { address, kept, selection, draws } = start
    const opened = open({
      plugin,
      address,
      pairing,
      kept,
      draws,
      refused: () => {
        if (chat !== opened) return
        chat = null
        opened.close()
        pair(address, 'lost')
      },
    })
    chat = opened
    opened.select(selection)
    draw(<ChatScreen chat={opened} />)
  }

  return {
    selection: ({ selection }) => chat?.select(selection),
    start: (start) => {
      const { kept, address } = start
      chat?.close()
      if (kept.pairing === null) pair(address, 'first')
      else talk(start, kept.pairing)
    },
  }
}
