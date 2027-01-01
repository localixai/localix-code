/**
 * Whether this chat's agent may use the apps of the Mac, beside the "+" in every composer: a quiet glyph while it may not, the
 * glyph lit with "Mac" beside it while it may. Nothing where there is no Wing, or it is off.
 */
import { Icon } from '../icons/icon.tsx'
import { letMac, useMacSaid } from './mac-chats.ts'
import { useWing } from './wing-on.ts'

const ON = 'This chat can use the apps on this Mac. Press to stop it.'
const OFF = 'Let this chat use the apps on this Mac'

/** `isNew`: a chat of Wing's own with no message yet, which may unless the person says no. */
export function MacButton({ chat, isNew }: { readonly chat: string; readonly isNew: boolean }) {
  const wing = useWing()
  const may = useMacSaid(chat) ?? isNew
  if (wing?.on !== true) return null
  return (
    <button
      type="button"
      className="lx-foot-chip lx-mac-chip"
      aria-pressed={may}
      aria-label="Use This Mac"
      title={may ? ON : OFF}
      // The caret stays in the field.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => letMac(chat, !may)}
    >
      <Icon name="wing" size={14} />
      {may ? <span className="lx-foot-chip-text">Mac</span> : null}
    </button>
  )
}
