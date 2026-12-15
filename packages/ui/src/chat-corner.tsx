/**
 * The chat's corner for a host with no title bar over its chat, as the editor's view has: New
 * Chat (back to the start page, the chat's draft), History (the chats over the screen) and
 * Settings (its list over the screen: the account, the machines and localixd, the agents, the
 * chat's own), told to the page as the editor's title actions tell it, the editor's gear the
 * same. The app's window and Chrome's side panel give it to `mount` as their `corner`.
 */
import type { HostMessage } from '@localix-code/contracts'

import { IconButton } from './controls/button.tsx'

export function ChatCorner({
  tell,
  newLabel = 'New Chat',
}: {
  readonly tell: (message: HostMessage) => void
  /** What a new chat is called where the corner stands: a workspace's is a work session. */
  readonly newLabel?: string
}) {
  return (
    <>
      <IconButton
        icon="plus"
        label={newLabel}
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
        icon="gear"
        label="Settings"
        size="sm"
        onClick={() => tell({ type: 'show', screen: 'settings' })}
      />
    </>
  )
}
