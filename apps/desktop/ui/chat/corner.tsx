//! The chat's corner in the app, which has no title bar over its chat as the editor's view has:
//! New Chat (back to the start page, the chat's draft) and History (the project's chats over the
//! screen), told to the page as the editor's title actions tell it.
import type { HostMessage } from '@localix-code/contracts'
import { IconButton } from '@localix-code/ui'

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
    </>
  )
}
