/**
 * The chat shown while it is new (not sent yet), at the head of a project's list: its name as its
 * tab and the crumbs say it ("Work Session 2", `chatName`), marked as the one shown, and "New" where
 * a session's time stands. So the list never says there is none while that chat is open, and a
 * press goes back to it. It is a row of the list's own look (`session-row.tsx`), with nothing to
 * rename or delete: there is no session yet.
 */
import { Icon } from '../icons/icon.tsx'

/** The new chat a project's list shows first: its name, and the way back to it. */
export interface DraftChat {
  readonly name: string
  readonly open: () => void
}

export function DraftRow({ draft }: { readonly draft: DraftChat }) {
  return (
    <ul className="lx-session-rows" aria-label="New chat">
      <li className="lx-session-row" data-on="">
        <button
          type="button"
          className="lx-session-button"
          aria-current="page"
          onClick={draft.open}
        >
          <span className="lx-row-lead">
            <Icon name="chat" size={14} />
          </span>
          <span className="lx-row-body">
            <span className="lx-row-main">
              <span className="lx-row-title">{draft.name}</span>
              <span className="lx-row-time">New</span>
            </span>
          </span>
        </button>
      </li>
    </ul>
  )
}
