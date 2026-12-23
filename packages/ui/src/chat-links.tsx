/**
 * What the chat is linked to in the app it is part of, at the head of the chat: a chip for each, as
 * a link in a message is drawn, that opens the thing in the app. A thing that could be linked and
 * is not is offered the same way, quieter. The app says what stands there; nothing here knows what
 * it is. It goes before the corner's actions (`ChatCorner`), on the same line.
 */
import { RefGlyph } from './composer/ref-glyph.tsx'

export interface ChatLink {
  /** An address only the app reads. */
  readonly at: string
  readonly label: string
  /** A figure beside the name, and whether it is good or bad news. */
  readonly note?: string
  readonly tone?: 'up' | 'down'
  /** Said on hover. */
  readonly title?: string
  /** Not linked: a press asks the app to link it. */
  readonly offered?: boolean
}

export function ChatLinks({
  links,
  open,
}: {
  readonly links: readonly ChatLink[]
  readonly open: (link: ChatLink) => void
}) {
  if (links.length === 0) return null
  return (
    <nav className="lx-chat-links" aria-label="Linked to this chat">
      {links.map((link) => (
        <span key={link.at} className="lx-chip" data-offered={link.offered ? '' : undefined}>
          <button
            type="button"
            className="lx-chip-main"
            title={link.title ?? link.label}
            onClick={() => open(link)}
          >
            <RefGlyph glyph="view" size={13} path={null} />
            <span className="lx-chip-name">{link.label}</span>
            {link.note ? (
              <span className="lx-chat-link-note" data-tone={link.tone}>
                {link.note}
              </span>
            ) : null}
          </button>
        </span>
      ))}
    </nav>
  )
}
