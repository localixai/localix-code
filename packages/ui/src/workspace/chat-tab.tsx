/** The same chat tab stands alone over a split pane or at the end of the document row. */
import { Icon } from '../icons/icon.tsx'
import { IconButton } from '../controls/button.tsx'

export interface ChatTab {
  readonly label: string
  readonly front: boolean
  readonly show: () => void
  readonly close: () => void
}
export function ChatTabButton({ tab }: { readonly tab: ChatTab }) {
  return (
    <div className="lx-chat-tab" data-front={tab.front || undefined}>
      <button type="button" role="tab" aria-selected={tab.front} onClick={tab.show}>
        <Icon name="chat" size={13} />
        <span>{tab.label}</span>
      </button>
      <IconButton icon="cross" size="sm" label="Close Chat" onClick={tab.close} />
    </div>
  )
}
