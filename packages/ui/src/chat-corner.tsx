/**
 * The chat's corner for a host with no title bar over its chat, as the editor's view has: New
 * Chat (back to the start page, the chat's draft), History (the chats over the screen) and
 * localixd (the daemon, its agents and the chat's settings, over the screen), told to the page as the editor's title actions tell it. The app's window and Chrome's side panel
 * give it to `mount` as their `corner`.
 */
import type { HostMessage } from '@localix-code/contracts'

import { IconButton } from './controls/button.tsx'

export function ChatCorner({ tell }: { readonly tell: (message: HostMessage) => void }) {
  return (
    <>
      <IconButton
        icon="plus"
        label="New Chat"
        size="sm"
        onClick={() => tell({ type: 'route', route: { kind: 'home' } })}
      />
      <IconButton
        icon="history"
        label="Chat History"
        size="sm"
        onClick={() => tell({ type: 'show', screen: 'history' })}
      />
      <IconButton
        icon="server"
        label="Manage localixd"
        size="sm"
        onClick={() => tell({ type: 'show', screen: 'daemon' })}
      />
    </>
  )
}
