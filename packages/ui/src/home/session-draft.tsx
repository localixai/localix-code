/**
 * The new chat (not sent yet) at the head of a project's list: its name as its tab and the crumbs
 * say it ("Work Session 2", `chatName`), and "New" where a session's time stands. Marked as the one
 * shown while it is; listed too while another chat is shown and it holds words or documents
 * (`workspace/draft-chat.ts`), so a press goes back to them. So the list never says there is none
 * while that chat is open. It is a row of the list's own look (`session-row.tsx`), with nothing to
 * rename or delete: there is no session yet.
 */
import { Icon } from '../icons/icon.tsx'

/** The new chat a project's list shows first: its name, whether it is shown, the way back to it. */
export interface DraftChat {
  readonly name: string
  readonly shown: boolean
  readonly open: () => void
}

export function DraftRow({ draft }: { readonly draft: DraftChat }) {
  return (
    <ul className="lx-session-rows lx-draft-rows" aria-label="New chat">
      <li className="lx-session-row" data-on={draft.shown ? '' : undefined}>
        <button
          type="button"
          className="lx-session-button"
          aria-current={draft.shown ? 'page' : undefined}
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
